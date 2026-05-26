import os
from flask import Flask, request, jsonify, send_from_directory
from datetime import datetime
from functools import wraps
from backend import database
from backend import sync_service

# Initialize Flask app, pointing the static folder to our frontend directory
app = Flask(__name__, static_folder='../frontend', static_url_path='')

def require_auth(f):
    """Decorator to enforce administrative passcode check for sensitive endpoints."""
    @wraps(f)
    def decorated(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        passcode = ""
        if auth_header.startswith("Bearer "):
            passcode = auth_header[7:].strip()
            
        expected_passcode = os.environ.get("ADMIN_PASSCODE", "admin123").strip()
        if passcode != expected_passcode:
            return jsonify({"status": "error", "message": "Unauthorized: Invalid or missing administrative passcode."}), 401
        return f(*args, **kwargs)
    return decorated

@app.route('/')
def serve_index():
    """Serve the landing index.html of our frontend dashboard."""
    return app.send_static_file('index.html')

@app.route('/admin')
def serve_admin():
    """Serve the landing index.html for secret administrative page."""
    return app.send_static_file('index.html')

@app.route('/<path:path>')
def serve_static(path):
    """Serve static CSS, JS, and image assets from the frontend directory."""
    return send_from_directory(app.static_folder, path)


@app.route('/api/auth/verify', methods=['POST'])
def verify_auth():
    """Verify if the provided administrative passcode is correct."""
    try:
        data = request.get_json() or {}
        passcode = data.get("passcode", "").strip()
        expected_passcode = os.environ.get("ADMIN_PASSCODE", "admin123").strip()
        if passcode == expected_passcode:
            return jsonify({"status": "success", "message": "Authenticated successfully."}), 200
        return jsonify({"status": "error", "message": "Invalid passcode."}), 401
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500


# ----------------- DASHBOARD API ENDPOINTS -----------------

@app.route('/api/dashboard-stats', methods=['GET'])
def get_dashboard_stats():
    """Compute aggregate analytics for the homepage cards and charts."""
    try:
        students = database.get_students()
        rooms = database.get_rooms()
        logs = database.get_logs()
        
        active_students = [s for s in students if s.get("status", "active") == "active"]
        total_students_count = len(students)
        active_students_count = len(active_students)
        tracked_rooms_count = len(rooms)
        
        # 1. Calculate class average completion rate
        avg_completion_rate = 0.0
        if active_students_count > 0 and tracked_rooms_count > 0:
            total_completion_ratio = 0.0
            for student in active_students:
                completed_count = len(student.get("completed_rooms", []))
                total_completion_ratio += (completed_count / tracked_rooms_count)
            avg_completion_rate = round((total_completion_ratio / active_students_count) * 100, 1)
            
        # 2. Identify the top performing student (highest completion score, resolved by streak)
        top_student = None
        if active_students:
            top_student = max(
                active_students, 
                key=lambda s: (s.get("completion_score", 0), s.get("streak", 0), s.get("points", 0))
            )
            
        # 3. Compile room difficulty breakdown
        difficulty_counts = {"easy": 0, "medium": 0, "hard": 0}
        for r in rooms:
            diff = r.get("difficulty", "easy").lower()
            if diff in difficulty_counts:
                difficulty_counts[diff] += 1
                
        # 4. Get last sync time
        last_sync_time = "Never"
        if logs:
            last_sync_time = logs[0].get("timestamp", "Never")
            
        stats = {
            "total_students": total_students_count,
            "active_students": active_students_count,
            "tracked_rooms": tracked_rooms_count,
            "avg_completion_rate": avg_completion_rate,
            "top_student": {
                "name": top_student["name"],
                "username": top_student["username"],
                "score": top_student.get("completion_score", 0),
                "avatar": top_student.get("avatar", "")
            } if top_student else None,
            "room_difficulty_distribution": difficulty_counts,
            "last_sync_time": last_sync_time
        }
        return jsonify({"status": "success", "data": stats}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": f"Server error: {str(e)}"}), 500

@app.route('/api/students', methods=['GET'])
def get_students_list():
    """Retrieve all students sorted by local tracker score, falling back to THM points."""
    try:
        students = database.get_students()
        
        # Sort students: Local Completion Score (Primary Descending), THM Points (Secondary Descending)
        sorted_students = sorted(
            students,
            key=lambda s: (s.get("completion_score", 0), s.get("points", 0)),
            reverse=True
        )
        return jsonify({"status": "success", "data": sorted_students}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/api/students', methods=['POST'])
@require_auth
def add_student():
    """Register a new student and sync their TryHackMe statistics immediately."""
    try:
        data = request.get_json() or {}
        name = data.get("name", "").strip()
        username = data.get("username", "").strip()
        
        if not name or not username:
            return jsonify({"status": "error", "message": "Real Name and TryHackMe Username are required."}), 400
            
        students = database.get_students()
        
        # Prevent duplicate usernames
        if any(s["username"].lower() == username.lower() for s in students):
            return jsonify({"status": "error", "message": f"Student with TryHackMe handle '{username}' already exists."}), 400
            
        # 1. Query TryHackMe to validate if the account is real
        is_valid, profile_data = sync_service.validate_username(username)
        if not is_valid:
            return jsonify({"status": "error", "message": f"TryHackMe account validation failed: {profile_data}"}), 400
            
        # 2. Insert new student container
        new_student = {
            "name": name,
            "username": username,
            "added_at": datetime.now().isoformat(),
            "status": "active",
            "avatar": profile_data.get("avatar", ""),
            "level": profile_data.get("level", 0),
            "points": profile_data.get("totalPoints", 0),
            "rank": profile_data.get("rank", "N/A"),
            "completedRoomsNumber": profile_data.get("completedRoomsNumber", 0),
            "streak": profile_data.get("streak", 0),
            "last_sync": None,
            "completion_score": 0,
            "completed_rooms": [],
            "raw_completions": []
        }
        
        students.append(new_student)
        database.save_students(students)
        
        # 3. Run a full background/immediate sync for this student to pull their completed rooms
        success, sync_result = sync_service.sync_student_data(username)
        
        # Load the updated student record to return to frontend
        updated_students = database.get_students()
        updated_student = next(s for s in updated_students if s["username"].lower() == username.lower())
        
        return jsonify({
            "status": "success", 
            "message": "Student registered successfully and synchronized!",
            "data": updated_student
        }), 201
        
    except Exception as e:
        return jsonify({"status": "error", "message": f"Server error: {str(e)}"}), 500

@app.route('/api/students/<username>', methods=['DELETE'])
@require_auth
def delete_student(username):
    """Remove a student from the tracker database."""
    try:
        students = database.get_students()
        filtered_students = [s for s in students if s["username"].lower() != username.lower()]
        
        if len(students) == len(filtered_students):
            return jsonify({"status": "error", "message": "Student not found."}), 404
            
        database.save_students(filtered_students)
        return jsonify({"status": "success", "message": f"Student '{username}' deleted successfully."}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/api/rooms', methods=['GET'])
def get_assigned_rooms():
    """Retrieve all rooms currently tracked by the administrator."""
    try:
        rooms = database.get_rooms()
        return jsonify({"status": "success", "data": rooms}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

@app.route('/api/rooms', methods=['POST'])
@require_auth
def add_assigned_room():
    """
    Assign a new room to track. 
    Triggers automatic score recalculation for all students using cached profiles, 
    updating the leaderboard instantly without slow network requests!
    """
    try:
        data = request.get_json() or {}
        code = data.get("code", "").lower().strip()
        title = data.get("title", "").strip()
        difficulty = data.get("difficulty", "easy").lower().strip()
        points = data.get("points", None)
        category = data.get("category", "General").strip()
        
        if not code or not title:
            return jsonify({"status": "error", "message": "Room Code and Room Title are required."}), 400
            
        # Enforce standard points if not supplied
        if points is None:
            if difficulty == "easy":
                points = 10
            elif difficulty == "medium":
                points = 20
            else:
                points = 50
        else:
            try:
                points = int(points)
            except ValueError:
                return jsonify({"status": "error", "message": "Points must be a valid number."}), 400
                
        rooms = database.get_rooms()
        
        # Prevent duplicates
        if any(r["code"].lower() == code.lower() for r in rooms):
            return jsonify({"status": "error", "message": f"Room with code '{code}' is already assigned."}), 400
            
        new_room = {
            "code": code,
            "title": title,
            "difficulty": difficulty,
            "points": points,
            "category": category,
            "added_at": datetime.now().isoformat()
        }
        
        rooms.append(new_room)
        database.save_rooms(rooms)
        
        # Auto-recalculate classroom progress immediately (zero network overhead!)
        sync_service.recalculate_all_scores()
        
        return jsonify({"status": "success", "message": f"Room '{title}' assigned successfully!", "data": new_room}), 201
        
    except Exception as e:
        return jsonify({"status": "error", "message": f"Server error: {str(e)}"}), 500

@app.route('/api/rooms/<code>', methods=['DELETE'])
@require_auth
def delete_assigned_room(code):
    """
    Unassign a tracked room. 
    Triggers immediate, network-free recalculation of student ranks and scores.
    """
    try:
        rooms = database.get_rooms()
        filtered_rooms = [r for r in rooms if r["code"].lower() != code.lower()]
        
        if len(rooms) == len(filtered_rooms):
            return jsonify({"status": "error", "message": "Tracked room not found."}), 404
            
        database.save_rooms(filtered_rooms)
        
        # Auto-recalculate classroom scores (zero network overhead!)
        sync_service.recalculate_all_scores()
        
        return jsonify({"status": "success", "message": f"Room with code '{code}' unassigned successfully."}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

# ----------------- SYNCHRONIZATION API ENDPOINTS -----------------

@app.route('/api/sync/all', methods=['POST'])
@require_auth
def trigger_sync_all():
    """Trigger a full scraper sync for all registered students."""
    try:
        success, details = sync_service.sync_all_students()
        if success:
            return jsonify({"status": "success", "message": "All active students synced successfully!", "details": details}), 200
        else:
            return jsonify({"status": "partial", "message": "Sync completed with some failures.", "details": details}), 200
    except Exception as e:
        database.add_log("failed", 0, f"Critical sync error: {str(e)}")
        return jsonify({"status": "error", "message": f"Sync process failed: {str(e)}"}), 500

@app.route('/api/sync/student/<username>', methods=['POST'])
@require_auth
def trigger_sync_student(username):
    """Force a live sync for a single student."""
    try:
        success, result = sync_service.sync_student_data(username)
        if success:
            return jsonify({
                "status": "success", 
                "message": f"Successfully synced student '{username}'!",
                "data": result
            }), 200
        else:
            return jsonify({"status": "error", "message": f"Failed to sync '{username}': {result}"}), 400
    except Exception as e:
        return jsonify({"status": "error", "message": f"Sync error: {str(e)}"}), 500

@app.route('/api/logs', methods=['GET'])
@require_auth
def get_sync_logs():
    """Retrieve the recent sync audit log history."""
    try:
        logs = database.get_logs()
        return jsonify({"status": "success", "data": logs[:50]}), 200
    except Exception as e:
        return jsonify({"status": "error", "message": str(e)}), 500

# Run Flask Application
if __name__ == '__main__':
    # Print boot details
    print("===================================================")
    print("  TryHackMe Dashboard Flask Application Booting Up...")
    print("  Host URL: http://localhost:5000")
    print("===================================================")
    app.run(host='0.0.0.0', port=5000, debug=True)
