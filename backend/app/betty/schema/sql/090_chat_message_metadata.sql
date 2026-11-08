-- #493: an Ask Betty message's user-visible metadata (an answer's headline,
-- steps, citations, chart and governed rows; a question's attachment file
-- names), so a saved chat reopens as it was streamed. Written and read only
-- through src/applications/chat-sessions/message-contract.ts, which versions
-- it ({"v": 1, ...}) and caps every field. Nullable: rows written before this
-- migration, and messages with nothing to keep, stay null and read back as
-- text only.

alter table betty_workforce.chat_messages
  add column if not exists metadata jsonb;
