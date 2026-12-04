-- 发送者自己填的显示名称。旧行没有名称。
-- 只给云函数用。不要为此给浏览器开放这张表。

ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS sender_name TEXT;

ALTER TABLE chat_messages DROP CONSTRAINT IF EXISTS chat_messages_sender_name_len;
ALTER TABLE chat_messages
  ADD CONSTRAINT chat_messages_sender_name_len
  CHECK (sender_name IS NULL OR char_length(sender_name) BETWEEN 1 AND 40);
