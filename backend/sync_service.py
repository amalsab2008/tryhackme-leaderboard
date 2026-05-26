import requests
import time
from datetime import datetime
from backend import database

# User-Agent headers to mimic a normal browser request and prevent Cloudflare/bot blocks
HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'en-US,en;q=0.9',
    'Referer': 'https://tryhackme.com/'
}

def validate_username(username):
    """
    Validate if a username exists on TryHackMe.
    Returns (True, profile_data) if valid, (False, error_msg) otherwise.
    """
    if not username or not username.strip():
        return False, "Username cannot be empty"
        
    url = f"https://tryhackme.com/api/v2/public-profile?username={username.strip()}"
    try:
        response = requests.get(url, headers=HEADERS, timeout=10)
        
        if response.status_code == 404:
            return False, "TryHackMe username does not exist"
        elif response.status_code != 200:
            return False, f"TryHackMe server returned error code {response.status_code}"
            
        data = response.json()
        if data.get("status") == "success" and "data" in data:
            return True, data["data"]
        else:
            return False, "Unexpected response format from TryHackMe API"
            
    except requests.exceptions.Timeout:
        return False, "Connection to TryHackMe timed out"
    except requests.exceptions.RequestException as e:
        return False, f"Failed to connect to TryHackMe: {str(e)}"

def sync_student_data(username):
    """
    Sync all TryHackMe stats and completed rooms for a single student.
    Returns (True, updated_student) on success, (False, error_msg) on failure.
    """
    username = username.strip()
    
    # 1. Fetch general public profile stats
    is_valid, profile_data = validate_username(username)
    if not is_valid:
        return False, profile_data # Returns the error message
        
    # 2. Paginate and fetch all completed rooms
    completed_rooms = []
    page = 1
    limit = 100
    has_more = True
    
    try:
        while has_more:
            rooms_url = f"https://tryhackme.com/api/v2/public-profile/completed-rooms?username={username}&limit={limit}&page={page}"
            response = requests.get(rooms_url, headers=HEADERS, timeout=10)
            
            if response.status_code != 200:
                return False, f"Failed to fetch completed rooms (Code: {response.status_code})"
                
            res_data = response.json()
            if res_data.get("status") != "success" or "data" not in res_data:
                return False, "Failed to parse completed rooms JSON payload"
                
            data_payload = res_data["data"]
            docs = data_payload.get("docs", [])
            
            for doc in docs:
                if "code" in doc:
                    completed_rooms.append({
                        "code": doc["code"].lower().strip(),
                        "title": doc.get("title", ""),
                        "difficulty": doc.get("difficulty", "easy"),
                        "type": doc.get("type", "walkthrough"),
                        "date": doc.get("dateDocsV2", {}).get("completed", None) or doc.get("date", None)
                    })
            
            # Check if there is a next page
            has_more = data_payload.get("hasNextPage", False)
            if has_more:
                page += 1
                time.sleep(0.2) # Friendly rate-limiting delay between page requests
                
    except Exception as e:
        return False, f"Error fetching completed rooms: {str(e)}"

    # 3. Calculate scores based on assigned rooms
    assigned_rooms = database.get_rooms()
    completed_codes = {r["code"] for r in completed_rooms}
    
    completion_score = 0
    completed_assigned_list = []
    
    for room in assigned_rooms:
        room_code = room["code"].lower().strip()
        if room_code in completed_codes:
            completion_score += room.get("points", 10)
            
            # Find the completion details from scraped rooms to fetch the completion date
            comp_detail = next((item for item in completed_rooms if item["code"] == room_code), {})
            completed_assigned_list.append({
                "code": room_code,
                "title": room["title"],
                "difficulty": room["difficulty"],
                "points_earned": room.get("points", 10),
                "date_completed": comp_detail.get("date", None)
            })

    # 4. Load current student profile to preserve metadata (like added_at, real name, active status)
    students = database.get_students()
    student_index = next((i for i, s in enumerate(students) if s["username"].lower() == username.lower()), None)
    
    if student_index is None:
        return False, "Student not found in local database"
        
    student = students[student_index]
    
    # Update student record with new stats
    student["avatar"] = profile_data.get("avatar", "")
    student["level"] = profile_data.get("level", 0)
    student["points"] = profile_data.get("totalPoints", 0)
    student["rank"] = profile_data.get("rank", "N/A")
    student["completedRoomsNumber"] = profile_data.get("completedRoomsNumber", 0)
    student["streak"] = profile_data.get("streak", 0)
    student["last_sync"] = datetime.now().isoformat()
    student["completion_score"] = completion_score
    student["completed_rooms"] = completed_assigned_list
    # Save the full scraped completion codes list so that when new rooms are assigned later, 
    # we can dynamically recalculate scores instantly without querying the external network!
    student["raw_completions"] = list(completed_codes)
    
    students[student_index] = student
    database.save_students(students)
    
    return True, student

def recalculate_all_scores():
    """
    Recalculate scores for all students based on their cached raw completions.
    This avoids querying the external TryHackMe server when a room is added or deleted!
    """
    students = database.get_students()
    assigned_rooms = database.get_rooms()
    
    for student in students:
        raw_completions = student.get("raw_completions", [])
        completed_codes = {c.lower().strip() for c in raw_completions}
        
        completion_score = 0
        completed_assigned_list = []
        
        for room in assigned_rooms:
            room_code = room["code"].lower().strip()
            if room_code in completed_codes:
                completion_score += room.get("points", 10)
                completed_assigned_list.append({
                    "code": room_code,
                    "title": room["title"],
                    "difficulty": room["difficulty"],
                    "points_earned": room.get("points", 10),
                    "date_completed": None # No timestamp available unless we re-fetch, but fine for fast syncs
                })
                
        student["completion_score"] = completion_score
        student["completed_rooms"] = completed_assigned_list
        
    database.save_students(students)

def sync_all_students():
    """
    Run sync for all active students in the database.
    Returns (True, count) on success, (False, details) on failure.
    """
    students = database.get_students()
    active_students = [s for s in students if s.get("status", "active") == "active"]
    
    if not active_students:
        database.add_log("success", 0, "No active students found to sync.")
        return True, 0
        
    success_count = 0
    failed_details = []
    
    for s in active_students:
        username = s["username"]
        success, result = sync_student_data(username)
        if success:
            success_count += 1
        else:
            failed_details.append(f"{username}: {result}")
        time.sleep(0.5) # Anti-spam cooling interval between students
        
    status = "success" if not failed_details else ("partial" if success_count > 0 else "failed")
    details = f"Successfully synced {success_count}/{len(active_students)} students."
    if failed_details:
        details += " Failures: " + "; ".join(failed_details)
        
    database.add_log(status, success_count, details)
    return success_count == len(active_students), details
