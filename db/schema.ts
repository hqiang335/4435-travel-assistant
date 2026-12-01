import { integer, primaryKey, sqliteTable, text, index } from "drizzle-orm/sqlite-core";

export const workspaces = sqliteTable("workspaces", {
  id: text("id").primaryKey(),
  revision: integer("revision").notNull().default(0),
  writeToken: text("write_token"),
});

export const documents = sqliteTable("workspace_documents", {
  owner: text("owner").notNull().references(() => workspaces.id),
  key: text("key").notNull(),
  value: text("value").notNull(),
}, t => [primaryKey({ columns: [t.owner, t.key] })]);

export const localUsers = sqliteTable("local_users", {
  username: text("username").primaryKey(),
  owner: text("owner").notNull().unique(),
  salt: text("salt").notNull(),
  passwordHash: text("password_hash").notNull(),
});

export const localSessions = sqliteTable("local_sessions", {
  digest: text("digest").primaryKey(),
  owner: text("owner").notNull().references(() => localUsers.owner),
  expires: integer("expires").notNull(),
}, t => [index("session_expiry").on(t.expires)]);

export const localAuthAttempts = sqliteTable("local_auth_attempts", {
  bucket: text("bucket").primaryKey(),
  count: integer("count").notNull(),
  expires: integer("expires").notNull(),
});
