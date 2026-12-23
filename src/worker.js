const API = "https://api.telegram.org";

async function tg(env, method, data = {}) {
  const response = await fetch(`${API}/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!result.ok) console.error("Telegram API:", method, result);
  return result;
}

async function reply(env, message, text) {
  return tg(env, "sendMessage", {
    chat_id: message.chat.id,
    text,
    reply_to_message_id: message.message_id
  });
}

async function isAdmin(env, chatId, userId) {
  const result = await tg(env, "getChatMember", {
    chat_id: chatId,
    user_id: userId
  });
  return result.ok && ["creator", "administrator"].includes(result.result.status);
}

async function getWelcome(env, chatId) {
  const row = await env.DB.prepare(
    "SELECT welcome_message FROM group_settings WHERE chat_id = ?"
  ).bind(String(chatId)).first();
  return row?.welcome_message || "Welcome {name} to {group}!";
}

async function setWelcome(env, chatId, template) {
  await env.DB.prepare(`
    INSERT INTO group_settings (chat_id, welcome_message) VALUES (?, ?)
    ON CONFLICT(chat_id) DO UPDATE SET welcome_message = excluded.welcome_message
  `).bind(String(chatId), template).run();
}

async function welcomeMembers(env, message) {
  const chatId = message.chat.id;
  const group = message.chat.title || "the group";
  const template = await getWelcome(env, chatId);

  for (const member of message.new_chat_members || []) {
    if (member.is_bot) continue;
    const name = [member.first_name, member.last_name].filter(Boolean).join(" ");
    await tg(env, "sendMessage", {
      chat_id: chatId,
      text: template.replaceAll("{name}", name).replaceAll("{group}", group)
    });
  }
}

async function handleCommand(env, message) {
  const chatId = message.chat.id;
  const actorId = message.from.id;
  const [rawCommand, ...args] = (message.text || "").trim().split(/\s+/);
  const cmd = rawCommand.split("@")[0].toLowerCase();
  const target = message.reply_to_message?.from;

  if (cmd === "/start" || cmd === "/help") {
    return reply(env, message,
      "AURA MUSE — GROUP MANAGER\n\n" +
      "Admin commands (reply to a member for moderation):\n" +
      "/welcome <text> — Set welcome message\n" +
      "/ban — Ban replied member\n/unban <user_id> — Unban by Telegram ID\n" +
      "/kick — Remove replied member\n/mute — Mute replied member\n" +
      "/unmute — Unmute replied member\n/promote — Promote replied member\n" +
      "/demote — Remove admin rights\n/del — Delete replied message\n\n" +
      "Welcome placeholders: {name}, {group}"
    );
  }

  const adminCommands = new Set([
    "/welcome", "/ban", "/unban", "/kick", "/mute",
    "/unmute", "/promote", "/demote", "/del"
  ]);
  if (!adminCommands.has(cmd)) return;

  if (!(await isAdmin(env, chatId, actorId))) {
    return reply(env, message, "Only group administrators can use this command.");
  }

  if (cmd === "/welcome") {
    const template = args.join(" ");
    if (!template) {
      return reply(env, message, "Usage: /welcome Welcome {name} to {group}!");
    }
    await setWelcome(env, chatId, template);
    return reply(env, message, "Welcome message saved.");
  }

  if (cmd === "/unban") {
    const userId = Number(args[0]);
    if (!Number.isSafeInteger(userId)) {
      return reply(env, message, "Usage: /unban USER_ID");
    }
    const result = await tg(env, "unbanChatMember", {
      chat_id: chatId, user_id: userId, only_if_banned: true
    });
    return reply(env, message, result.ok ? "Member unbanned." : "Unban failed. Check permissions and user ID.");
  }

  if (cmd === "/del") {
    if (!message.reply_to_message) {
      return reply(env, message, "Reply to a message with /del.");
    }
    const result = await tg(env, "deleteMessage", {
      chat_id: chatId, message_id: message.reply_to_message.message_id
    });
    await tg(env, "deleteMessage", { chat_id: chatId, message_id: message.message_id });
    if (!result.ok) console.error("Unable to delete replied-to message.");
    return;
  }

  if (!target) {
    return reply(env, message, "Reply to the member's message to use this command.");
  }
  if (target.is_bot) return reply(env, message, "This command cannot target bots.");
  if (target.id === actorId) return reply(env, message, "You cannot target yourself.");

  const targetAdmin = await isAdmin(env, chatId, target.id);
  if (targetAdmin && cmd !== "/demote") {
    return reply(env, message, "This member is an administrator. Demote them first.");
  }

  let result;
  if (cmd === "/ban" || cmd === "/kick") {
    result = await tg(env, "banChatMember", { chat_id: chatId, user_id: target.id });
    if (result.ok && cmd === "/kick") {
      await tg(env, "unbanChatMember", {
        chat_id: chatId, user_id: target.id, only_if_banned: true
      });
    }
  } else if (cmd === "/mute" || cmd === "/unmute") {
    const permissions = cmd === "/mute"
      ? {
          can_send_messages: false, can_send_audios: false, can_send_documents: false,
          can_send_photos: false, can_send_videos: false, can_send_video_notes: false,
          can_send_voice_notes: false, can_send_polls: false,
          can_send_other_messages: false, can_add_web_page_previews: false
        }
      : {
          can_send_messages: true, can_send_audios: true, can_send_documents: true,
          can_send_photos: true, can_send_videos: true, can_send_video_notes: true,
          can_send_voice_notes: true, can_send_polls: true,
          can_send_other_messages: true, can_add_web_page_previews: true
        };
    result = await tg(env, "restrictChatMember", {
      chat_id: chatId, user_id: target.id, permissions
    });
  } else if (cmd === "/promote" || cmd === "/demote") {
    const enabled = cmd === "/promote";
    result = await tg(env, "promoteChatMember", {
      chat_id: chatId,
      user_id: target.id,
      can_manage_chat: enabled,
      can_delete_messages: enabled,
      can_manage_video_chats: enabled,
      can_restrict_members: enabled,
      can_promote_members: false,
      can_change_info: false,
      can_invite_users: enabled,
      can_pin_messages: enabled,
      can_post_messages: false,
      can_edit_messages: false,
      can_manage_topics: enabled
    });
  }

  return reply(env, message,
    result?.ok ? "Command completed." :
    "Telegram rejected this action. Check bot permissions and admin hierarchy.");
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("AURA MUSE Group Manager is online.");
    }
    if (!env.BOT_TOKEN || !env.DB) {
      return new Response("Missing BOT_TOKEN or D1 binding.", { status: 500 });
    }

    try {
      const update = await request.json();
      const message = update.message;
      if (!message) return Response.json({ ok: true });

      if (message.new_chat_members?.length) await welcomeMembers(env, message);
      if (message.chat.type !== "private" && message.text?.startsWith("/")) {
        await handleCommand(env, message);
      }
      return Response.json({ ok: true });
    } catch (error) {
      console.error(error);
      return Response.json({ ok: false }, { status: 500 });
    }
  }
};
