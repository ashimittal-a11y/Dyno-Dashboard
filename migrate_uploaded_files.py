import json
import re
import urllib.request
import urllib.error
import pandas as pd

import os

# 1. Read Supabase configuration strictly from environment variables
supabase_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
supabase_service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
supabase_key = os.environ.get("SUPABASE_KEY", "").strip() or supabase_service_key

if not supabase_url or not supabase_key:
    print("Error: Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_KEY) in environment variables.")
    exit(1)

# 2. Authenticate with Supabase via service role key or admin env credentials
if supabase_service_key:
    access_token = supabase_service_key
    print("Using configured Supabase service role key.")
else:
    admin_email = os.environ.get("SUPABASE_ADMIN_EMAIL", "").strip()
    admin_password = os.environ.get("SUPABASE_ADMIN_PASSWORD", "").strip()
    if not admin_email or not admin_password:
        print("Error: Set SUPABASE_ADMIN_EMAIL and SUPABASE_ADMIN_PASSWORD in environment variables.")
        exit(1)
    login_url = f"{supabase_url}/auth/v1/token?grant_type=password"
    login_data = json.dumps({
        "email": admin_email,
        "password": admin_password
    }).encode('utf-8')
    req = urllib.request.Request(
        login_url,
        data=login_data,
        headers={
            "apikey": supabase_key,
            "Content-Type": "application/json"
        },
        method="POST"
    )
    try:
        with urllib.request.urlopen(req) as res:
            login_res = json.loads(res.read().decode('utf-8'))
            access_token = login_res.get("access_token")
            print("Successfully authenticated as admin.")
    except urllib.error.HTTPError:
        print("Login failed: verify SUPABASE_ADMIN_EMAIL and SUPABASE_ADMIN_PASSWORD environment variables.")
        exit(1)

# 3. Load CSV
print("Loading uploaded_files_rows.csv...")
df = pd.read_csv("uploaded_files_rows.csv")
print(f"Loaded {len(df)} rows.")

# 4. Insert rows in batches
batch_size = 5
total_rows = len(df)
url = f"{supabase_url}/rest/v1/uploaded_files"

for i in range(0, total_rows, batch_size):
    batch = df.iloc[i:i+batch_size]
    payload = []
    
    for _, row in batch.iterrows():
        # Parse data string back to JSON list/dict
        data_json = json.loads(row['data']) if isinstance(row['data'], str) else row['data']
        payload.append({
            "id": row['id'],
            "name": row['name'],
            "upload_date": row['upload_date'],
            "record_count": int(row['record_count']),
            "data": data_json
        })
    
    # POST to rest endpoint
    post_data = json.dumps(payload).encode('utf-8')
    post_req = urllib.request.Request(
        url,
        data=post_data,
        headers={
            "apikey": supabase_key,
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Prefer": "resolution=merge-duplicates"
        },
        method="POST"
    )
    
    try:
        with urllib.request.urlopen(post_req) as res:
            print(f"Successfully uploaded batch {i//batch_size + 1}/{(total_rows-1)//batch_size + 1} (Rows {i} to {min(i+batch_size, total_rows)})")
    except urllib.error.HTTPError as e:
        print(f"Error uploading batch: {e.read().decode('utf-8')}")
        print("\n[!] IMPORTANT: Please ensure you have created the 'uploaded_files' table in your new Supabase dashboard under SQL Editor using the query from the plan, and then run this script again.")
        exit(1)

print("Migration completed successfully!")
