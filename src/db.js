import sqlite3 from 'sqlite3';
import { open } from 'sqlite';

let dbPromise = null;

async function init() {
  const db = await open({
    filename: './database.sqlite',
    driver: sqlite3.Database,
  });

  await db.exec(`
    CREATE TABLE IF NOT EXISTS Sessions (
      session_id TEXT PRIMARY KEY,
      user TEXT,
      mainPrompt TEXT,
      timestamp TEXT
    );

    CREATE TABLE IF NOT EXISTS debugSessions (
      debug_session_id TEXT,
      user_name TEXT,
      debugPrompt TEXT,
      timestamp INTEGER
    );

    CREATE TABLE IF NOT EXISTS mainPrompts (
      prompt_id INTEGER PRIMARY KEY AUTOINCREMENT,
      mainPrompt TEXT NOT NULL,
      api_response TEXT NOT NULL,
      time TEXT,
      user_name TEXT,
      session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS debugPrompts (
      prompt_id INTEGER PRIMARY KEY AUTOINCREMENT,
      debugPrompt TEXT NOT NULL,
      api_response TEXT NOT NULL,
      debug_context TEXT,
      time TEXT,
      user_name TEXT,
      debug_session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS containers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      frontend_id TEXT,
      name TEXT,
      requirements TEXT,
      code TEXT,
      time TEXT,
      last_updated TEXT,
      user_name TEXT,
      session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS debugContainers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      frontend_id TEXT,
      name TEXT,
      requirements TEXT,
      code TEXT,
      time TEXT,
      last_updated TEXT,
      user_name TEXT,
      debug_session_id TEXT
    );

    CREATE TABLE IF NOT EXISTS webSVGs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      search_id TEXT,
      query TEXT,
      timestamp TEXT,
      svg1 TEXT,
      svg2 TEXT,
      svg3 TEXT,
      svg4 TEXT,
      svg5 TEXT
    );
  `);

  return db;
}

export function getDb() {
  if (!dbPromise) dbPromise = init();
  return dbPromise;
}

export function getTime() {
  return new Date().toISOString().replace('T', ' ').split('.')[0];
}
