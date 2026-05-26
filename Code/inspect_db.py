import sqlite3

conn = sqlite3.connect("gesture_db.db")
cur = conn.cursor()

print("=== Tables ===")
cur.execute("SELECT name FROM sqlite_master WHERE type='table';")
tables = cur.fetchall()
for t in tables:
    print(" -", t[0])

print("\n=== Columns for each table ===")
for t in tables:
    table_name = t[0]
    print(f"\nTable: {table_name}")
    cur.execute(f"PRAGMA table_info({table_name});")
    for col in cur.fetchall():
        # (cid, name, type, notnull, dflt_value, pk)
        print("  -", col)

conn.close()
