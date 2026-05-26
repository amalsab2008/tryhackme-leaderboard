import os
import json
import threading
from datetime import datetime

# Calculate absolute path for data files
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(BASE_DIR, 'data')
STUDENTS_FILE = os.path.join(DATA_DIR, 'students.json')
ROOMS_FILE = os.path.join(DATA_DIR, 'rooms.json')
LOGS_FILE = os.path.join(DATA_DIR, 'sync_logs.json')

# Create a reentrant lock to ensure thread safety for file operations
db_lock = threading.RLock()

def ensure_data_dir():
    """Ensure that the data directory and the JSON database files exist."""
    with db_lock:
        if not os.path.exists(DATA_DIR):
            os.makedirs(DATA_DIR)
        
        # Initialize students.json as an empty list if it doesn't exist or is invalid
        if not os.path.exists(STUDENTS_FILE) or os.path.getsize(STUDENTS_FILE) == 0:
            with open(STUDENTS_FILE, 'w', encoding='utf-8') as f:
                json.dump([], f, indent=4)
        else:
            try:
                with open(STUDENTS_FILE, 'r', encoding='utf-8') as f:
                    json.load(f)
            except json.JSONDecodeError:
                with open(STUDENTS_FILE, 'w', encoding='utf-8') as f:
                    json.dump([], f, indent=4)
                    
        # Initialize rooms.json as an empty list if it doesn't exist or is invalid
        if not os.path.exists(ROOMS_FILE) or os.path.getsize(ROOMS_FILE) == 0:
            with open(ROOMS_FILE, 'w', encoding='utf-8') as f:
                json.dump([], f, indent=4)
        else:
            try:
                with open(ROOMS_FILE, 'r', encoding='utf-8') as f:
                    json.load(f)
            except json.JSONDecodeError:
                with open(ROOMS_FILE, 'w', encoding='utf-8') as f:
                    json.dump([], f, indent=4)

        # Initialize sync_logs.json as an empty list if it doesn't exist or is invalid
        if not os.path.exists(LOGS_FILE) or os.path.getsize(LOGS_FILE) == 0:
            with open(LOGS_FILE, 'w', encoding='utf-8') as f:
                json.dump([], f, indent=4)
        else:
            try:
                with open(LOGS_FILE, 'r', encoding='utf-8') as f:
                    json.load(f)
            except json.JSONDecodeError:
                with open(LOGS_FILE, 'w', encoding='utf-8') as f:
                    json.dump([], f, indent=4)

# Ensure folders exist when this module is imported
ensure_data_dir()

def get_students():
    """Load all students from the database."""
    with db_lock:
        ensure_data_dir()
        try:
            with open(STUDENTS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            print(f"[DB ERROR] Failed to read students file: {e}")
            return []

def save_students(students):
    """Save the complete student list to the database."""
    with db_lock:
        ensure_data_dir()
        try:
            with open(STUDENTS_FILE, 'w', encoding='utf-8') as f:
                json.dump(students, f, indent=4)
            return True
        except Exception as e:
            print(f"[DB ERROR] Failed to write students file: {e}")
            return False

def get_rooms():
    """Load all tracked rooms from the database."""
    with db_lock:
        ensure_data_dir()
        try:
            with open(ROOMS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            print(f"[DB ERROR] Failed to read rooms file: {e}")
            return []

def save_rooms(rooms):
    """Save the complete tracked rooms list to the database."""
    with db_lock:
        ensure_data_dir()
        try:
            with open(ROOMS_FILE, 'w', encoding='utf-8') as f:
                json.dump(rooms, f, indent=4)
            return True
        except Exception as e:
            print(f"[DB ERROR] Failed to write rooms file: {e}")
            return False

def get_logs():
    """Load sync logs."""
    with db_lock:
        ensure_data_dir()
        try:
            with open(LOGS_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception as e:
            print(f"[DB ERROR] Failed to read logs file: {e}")
            return []

def add_log(status, students_count, details):
    """Append a new log entry to the sync history (retains last 100 logs)."""
    with db_lock:
        ensure_data_dir()
        try:
            logs = get_logs()
            new_log = {
                "timestamp": datetime.now().isoformat(),
                "status": status,
                "students_synced": students_count,
                "details": details
            }
            logs.insert(0, new_log) # Keep newest logs at the top
            logs = logs[:100]       # Limit history to 100 entries
            
            with open(LOGS_FILE, 'w', encoding='utf-8') as f:
                json.dump(logs, f, indent=4)
            return True
        except Exception as e:
            print(f"[DB ERROR] Failed to append to log file: {e}")
            return False
