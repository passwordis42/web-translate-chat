-- 管理员清空记录。每清空一次五个群就插一行，id 最大值就是「清空次数」。
-- 云函数在 /cursor 和 GET /messages 里返回它，网页发现变了就清掉本地记录、把接收位置归零。
-- 只给云函数用，不给浏览器开放。不删数据，也不随消息的 24 小时保留期删除。

CREATE TABLE IF NOT EXISTS chat_clears (
  id BIGSERIAL PRIMARY KEY,
  cleared_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE chat_clears ENABLE ROW LEVEL SECURITY;
