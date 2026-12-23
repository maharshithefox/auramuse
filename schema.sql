CREATE TABLE IF NOT EXISTS group_settings (
  chat_id TEXT PRIMARY KEY,
  welcome_message TEXT NOT NULL DEFAULT 'Welcome {name} to {group}!'
);
