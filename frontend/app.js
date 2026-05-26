// ------------------ FRONTEND APPLICATION CONTROLLER ------------------

// Global Application State Variables
let currentTab = 'dashboard';
let studentsData = [];
let roomsData = [];
let dashboardStats = null;
let difficultyChart = null;
let selectedStudent = null; // Currently viewed student in the detailed modal
let isAdmin = false; // Tracks if administrative dashboard is unlocked

// Custom fetch wrapper to handle auth headers and 401 unauth responses globally
async function apiFetch(url, options = {}) {
    options.headers = options.headers || {};
    const passcode = localStorage.getItem('admin_passcode');
    if (passcode) {
        options.headers['Authorization'] = `Bearer ${passcode}`;
    }
    
    const res = await fetch(url, options);
    
    if (res.status === 401) {
        if (isAdmin) {
            localStorage.removeItem('admin_passcode');
            setAdminState(false);
            switchTab('leaderboard');
            showToast('error', 'Session Expired', 'Passcode authorization has expired. Reverted to public view.');
        }
        throw new Error('Unauthorized');
    }
    
    return res;
}

// Administrative visibility state manager
function setAdminState(adminActive) {
    isAdmin = adminActive;
    
    const sidebar = document.getElementById('admin-sidebar');
    const publicBranding = document.getElementById('public-branding');
    const viewTitle = document.getElementById('view-title');
    const modalSyncBtn = document.getElementById('modal-sync-btn');
    
    if (isAdmin) {
        if (sidebar) sidebar.classList.remove('hidden');
        if (publicBranding) publicBranding.classList.add('hidden');
        if (viewTitle) viewTitle.classList.remove('hidden');
        if (modalSyncBtn) modalSyncBtn.classList.remove('hidden');
    } else {
        if (sidebar) sidebar.classList.add('hidden');
        if (publicBranding) publicBranding.classList.remove('hidden');
        if (viewTitle) viewTitle.classList.add('hidden');
        if (modalSyncBtn) modalSyncBtn.classList.add('hidden');
        
        // Remove active highlights on sidebar buttons
        document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));
    }
    
    // Rerender Lucide SVG icons to sync dynamic updates
    if (window.lucide) {
        lucide.createIcons();
    }
}

// Perform baseline authentication handshake on load
async function checkAdminAuth() {
    const passcode = localStorage.getItem('admin_passcode');
    if (!passcode) {
        setAdminState(false);
        return;
    }
    
    try {
        const res = await fetch('/api/auth/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ passcode })
        });
        
        if (res.status === 200) {
            setAdminState(true);
        } else {
            localStorage.removeItem('admin_passcode');
            setAdminState(false);
        }
    } catch (e) {
        console.error("Authentication handshake failed:", e);
        setAdminState(false);
    }
}

// Initialize the Application on Load
document.addEventListener('DOMContentLoaded', async () => {
    // Start active clock in the header
    updateHeaderTime();
    setInterval(updateHeaderTime, 1000);
    
    // Complete security handshake
    await checkAdminAuth();
    
    // Check if browser url pathname is /admin and prompt auth if not active
    const isAdminPath = window.location.pathname.startsWith('/admin') || window.location.hash === '#admin';
    if (isAdminPath && !isAdmin) {
        openAdminLoginModal();
    }
    
    // Switch to initial tab (Dashboard if admin, Leaderboard if student)
    if (!isAdmin) {
        switchTab('leaderboard');
    } else {
        switchTab('dashboard');
    }
    
    // Load database directories
    loadAllData();
});

// Update the UTC and Local Clock displayed in the Header
function updateHeaderTime() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    document.getElementById('header-time').textContent = timeStr;
}

// Coordinate loading of all core datasets from the backend REST API
async function loadAllData(silent = false) {
    if (!silent) showLoader('Fetching Data...');
    try {
        const promises = [
            fetchStudents(),
            fetchRooms()
        ];
        
        if (isAdmin) {
            promises.push(fetchDashboardStats());
        }
        
        await Promise.all(promises);
        
        // Refresh the current tab render
        renderCurrentTab();
        
        if (isAdmin) {
            updateSyncLogsPanel();
        }
    } catch (error) {
        console.error("Data load failed:", error);
        showToast("error", "Data load failed", "Could not fetch stats from local API server.");
    } finally {
        if (!silent) hideLoader();
    }
}

// ------------------ API CALLS ------------------

async function fetchDashboardStats() {
    const res = await apiFetch('/api/dashboard-stats');
    const payload = await res.json();
    if (payload.status === 'success') {
        dashboardStats = payload.data;
    }
}

async function fetchStudents() {
    const res = await apiFetch('/api/students');
    const payload = await res.json();
    if (payload.status === 'success') {
        studentsData = payload.data;
    }
}

async function fetchRooms() {
    const res = await apiFetch('/api/rooms');
    const payload = await res.json();
    if (payload.status === 'success') {
        roomsData = payload.data;
    }
}

// ------------------ ROUTER & VIEW SWITCHER ------------------

function switchTab(tabId) {
    // If not admin, restrict all tabs except leaderboard
    if (!isAdmin && tabId !== 'leaderboard') {
        tabId = 'leaderboard';
    }
    
    currentTab = tabId;
    
    // 1. Toggle Active Classes on Left Sidebar Navigation Buttons
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('active');
    });
    const activeBtn = document.getElementById(`nav-${tabId}`);
    if (activeBtn) activeBtn.classList.add('active');
    
    // 2. Hide all tab view sections and show the active one
    document.querySelectorAll('.tab-view').forEach(view => {
        view.classList.add('hidden');
    });
    const activeView = document.getElementById(`tab-${tabId}`);
    if (activeView) activeView.classList.remove('hidden');
    
    // 3. Update view title in the header
    const titles = {
        'dashboard': 'Dashboard Overview',
        'leaderboard': 'Student Leaderboard',
        'rooms': 'Tracked Room Assignments',
        'students': 'Student Registry Panel'
    };
    const titleEl = document.getElementById('view-title');
    if (titleEl) {
        titleEl.textContent = titles[tabId] || 'Overview';
    }
    
    // 4. Trigger specific rendering pipelines for the current tab
    renderCurrentTab();
}

function renderCurrentTab() {
    lucide.createIcons(); // Instantly compile Lucide SVG Icons in active view
    
    if (currentTab === 'dashboard') {
        renderDashboardView();
    } else if (currentTab === 'leaderboard') {
        renderLeaderboardTable();
    } else if (currentTab === 'rooms') {
        renderRoomsTable();
    } else if (currentTab === 'students') {
        renderStudentsTable();
    }
}

// ------------------ DASHBOARD VIEW RENDERER ------------------

function renderDashboardView() {
    if (!dashboardStats) return;
    
    // Populate cards
    document.getElementById('stat-total-students').textContent = dashboardStats.total_students;
    document.getElementById('stat-active-students').textContent = `${dashboardStats.active_students} Active`;
    
    document.getElementById('stat-tracked-rooms').textContent = dashboardStats.tracked_rooms;
    
    document.getElementById('stat-avg-completion').textContent = `${dashboardStats.avg_completion_rate}%`;
    document.getElementById('stat-avg-progress-bar').style.width = `${dashboardStats.avg_completion_rate}%`;
    
    // Populate Top Student Info card
    const topSt = dashboardStats.top_student;
    if (topSt) {
        document.getElementById('stat-top-student-name').textContent = topSt.name;
        document.getElementById('stat-top-student-pts').textContent = topSt.score;
        document.getElementById('stat-top-student-avatar').src = topSt.avatar || 'https://tryhackme-images.s3.amazonaws.com/user-avatars/default.png';
    } else {
        document.getElementById('stat-top-student-name').textContent = 'None';
        document.getElementById('stat-top-student-pts').textContent = '0';
        document.getElementById('stat-top-student-avatar').src = 'https://tryhackme-images.s3.amazonaws.com/user-avatars/default.png';
    }
    
    // Format Last Sync indicator
    const lastSyncTime = dashboardStats.last_sync_time;
    if (lastSyncTime !== 'Never') {
        const d = new Date(lastSyncTime);
        document.getElementById('last-sync-text').textContent = `Last Synced: ${d.toLocaleTimeString()} (${d.toLocaleDateString()})`;
        
        // Pulse green sync indicator glow
        const ind = document.getElementById('sync-indicator');
        ind.className = "h-2.5 w-2.5 rounded-full bg-emerald-500 status-dot-active animate-pulse";
    } else {
        document.getElementById('last-sync-text').textContent = "Last Synced: Never";
        const ind = document.getElementById('sync-indicator');
        ind.className = "h-2.5 w-2.5 rounded-full bg-slate-600 animate-pulse";
    }
    
    // Render Doughnut Chart using Chart.js
    renderDifficultyDoughnut(dashboardStats.room_difficulty_distribution);
}

function renderDifficultyDoughnut(distribution) {
    const canvas = document.getElementById('chartDifficulty');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    
    // Prevent duplicate canvases
    if (difficultyChart) {
        difficultyChart.destroy();
    }
    
    const hasData = (distribution.easy + distribution.medium + distribution.hard) > 0;
    
    difficultyChart = new Chart(ctx, {
        type: 'doughnut',
        data: {
            labels: ['Easy (10 Pts)', 'Medium (20 Pts)', 'Hard (50 Pts)'],
            datasets: [{
                data: hasData ? [distribution.easy, distribution.medium, distribution.hard] : [1, 0, 0],
                backgroundColor: hasData ? [
                    'rgba(20, 184, 166, 0.75)', // Teal
                    'rgba(249, 115, 22, 0.75)',  // Orange
                    'rgba(239, 68, 68, 0.75)'   // Red
                ] : ['rgba(148, 163, 184, 0.15)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0)'],
                borderWidth: 2,
                borderColor: '#0f172a',
                hoverOffset: hasData ? 6 : 0
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        color: '#94a3b8',
                        font: {
                            family: 'Inter',
                            size: 11,
                            weight: '500'
                        },
                        padding: 16
                    }
                },
                tooltip: {
                    enabled: hasData
                }
            },
            cutout: '70%'
        }
    });
}

// Update the sync history feed inside the dashboard sidebar/panel
async function updateSyncLogsPanel() {
    try {
        const res = await apiFetch('/api/logs');
        const payload = await res.json();
        if (payload.status === 'success') {
            const container = document.getElementById('dashboard-logs');
            if (!container) return;
            
            if (payload.data.length === 0) {
                container.innerHTML = `<div class="text-slate-500">No sync logs recorded yet.</div>`;
                return;
            }
            
            container.innerHTML = payload.data.slice(0, 10).map(log => {
                const date = new Date(log.timestamp);
                const timeStr = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
                
                let colorClass = "text-slate-400";
                if (log.status === 'success') colorClass = "text-emerald-400";
                else if (log.status === 'failed') colorClass = "text-rose-400";
                else if (log.status === 'partial') colorClass = "text-amber-400";
                
                return `
                    <div class="border-b border-slate-900 pb-1.5 last:border-b-0">
                        <span class="text-slate-500 font-bold">[${timeStr}]</span>
                        <span class="${colorClass} font-semibold uppercase">${log.status}</span>:
                        <span class="text-slate-300">${log.details}</span>
                    </div>
                `;
            }).join('');
        }
    } catch (e) {
        console.error("Failed to load logs:", e);
    }
}

// ------------------ LEADERBOARD VIEW RENDERER ------------------

function renderLeaderboardTable(filterQuery = '') {
    const tbody = document.getElementById('leaderboard-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '';
    
    const filtered = studentsData.filter(student => {
        const nameMatch = student.name.toLowerCase().includes(filterQuery.toLowerCase());
        const userMatch = student.username.toLowerCase().includes(filterQuery.toLowerCase());
        return nameMatch || userMatch;
    });
    
    if (filtered.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" class="text-center py-10 text-slate-500 text-xs">
                    <i data-lucide="info" class="h-8 w-8 mx-auto mb-2 text-slate-600 block"></i>
                    No registered students match the search criteria.
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }
    
    filtered.forEach((student, index) => {
        const rankPos = index + 1;
        let rankBadge = '';
        
        // Trophy medals styling for Top 3
        if (rankPos === 1) {
            rankBadge = `<span class="badge-gold h-7 w-7 rounded-full flex items-center justify-center text-slate-950 font-extrabold text-xs shadow-md"><i data-lucide="crown" class="h-3.5 w-3.5 text-slate-950"></i></span>`;
        } else if (rankPos === 2) {
            rankBadge = `<span class="badge-silver h-7 w-7 rounded-full flex items-center justify-center text-white font-extrabold text-xs shadow-md">2</span>`;
        } else if (rankPos === 3) {
            rankBadge = `<span class="badge-bronze h-7 w-7 rounded-full flex items-center justify-center text-white font-extrabold text-xs shadow-md">3</span>`;
        } else {
            rankBadge = `<span class="text-slate-500 font-semibold text-xs font-mono">${rankPos}</span>`;
        }
        
        // Syllabus completion ratio
        const totalRooms = roomsData.length;
        const completedCount = student.completed_rooms ? student.completed_rooms.length : 0;
        const ratioText = `${completedCount}/${totalRooms}`;
        const ratioPercent = totalRooms > 0 ? Math.round((completedCount / totalRooms) * 100) : 0;
        
        // Streaks fire icon indicator
        const streakText = student.streak > 0 
            ? `<span class="text-orange-400 font-bold flex items-center justify-center space-x-0.5"><i data-lucide="flame" class="h-3.5 w-3.5 shrink-0 inline text-orange-500 fill-orange-500/20"></i><span>${student.streak}</span></span>`
            : `<span class="text-slate-600">-</span>`;
            
        const avatarUrl = student.avatar || 'https://tryhackme-images.s3.amazonaws.com/user-avatars/default.png';
        
        const row = document.createElement('tr');
        row.className = "border-b border-slate-900/60 hover:bg-slate-900/10 transition-colors";
        row.innerHTML = `
            <td class="px-6 py-4 flex justify-center items-center h-full">${rankBadge}</td>
            <td class="px-6 py-4">
                <div class="flex items-center space-x-3.5">
                    <img src="${avatarUrl}" alt="Avatar" class="h-8 w-8 rounded-lg bg-slate-800 border border-slate-700/60 object-cover shrink-0">
                    <div class="font-display font-semibold text-white text-xs">${student.name}</div>
                </div>
            </td>
            <td class="px-6 py-4 text-xs font-mono text-indigo-400">${student.username}</td>
            <td class="px-6 py-4 text-center">
                <div class="flex flex-col items-center justify-center space-y-1">
                    <span class="text-xs font-bold text-slate-300 font-mono">${ratioText}</span>
                    <div class="w-16 bg-slate-800 rounded-full h-1 overflow-hidden">
                        <div class="bg-indigo-500 h-1" style="width: ${ratioPercent}%"></div>
                    </div>
                </div>
            </td>
            <td class="px-6 py-4 text-center font-display font-bold text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400 text-sm font-mono">${student.completion_score}</td>
            <td class="px-6 py-4 text-center font-mono text-xs text-slate-300">${student.points.toLocaleString()}</td>
            <td class="px-6 py-4 text-center font-mono text-[11px] text-slate-400">${student.rank}</td>
            <td class="px-6 py-4 text-center">${streakText}</td>
            <td class="px-6 py-4 text-center">
                <button onclick="openStudentModal('${student.username}')" class="bg-slate-800 hover:bg-slate-700 hover:text-white border border-slate-700/30 text-slate-300 font-semibold py-1.5 px-3 rounded-lg text-[10px] transition duration-200 uppercase tracking-wider flex items-center justify-center space-x-1 mx-auto">
                    <i data-lucide="eye" class="h-3 w-3 shrink-0"></i>
                    <span>Inspect</span>
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
    
    lucide.createIcons();
}

function filterLeaderboard() {
    const q = document.getElementById('leaderboard-search').value;
    renderLeaderboardTable(q);
}

// ------------------ ASSIGNED ROOMS VIEW RENDERER ------------------

function renderRoomsTable() {
    const tbody = document.getElementById('rooms-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '';
    document.getElementById('room-badge-count').textContent = `${roomsData.length} Rooms`;
    
    if (roomsData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-10 text-slate-500 text-xs">
                    <i data-lucide="info" class="h-8 w-8 mx-auto mb-2 text-slate-600 block"></i>
                    No room assignments tracked yet. Register an assignment on the left panel!
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }
    
    roomsData.forEach(room => {
        let diffClass = "diff-badge-easy";
        if (room.difficulty === 'medium') diffClass = "diff-badge-medium";
        else if (room.difficulty === 'hard') diffClass = "diff-badge-hard";
        
        const row = document.createElement('tr');
        row.className = "border-b border-slate-900/60 hover:bg-slate-900/10 transition-colors text-xs";
        row.innerHTML = `
            <td class="px-5 py-3.5 font-display font-semibold text-white">${room.title}</td>
            <td class="px-5 py-3.5 font-mono text-indigo-400">${room.code}</td>
            <td class="px-5 py-3.5 text-center">
                <span class="px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider ${diffClass}">${room.difficulty}</span>
            </td>
            <td class="px-5 py-3.5 text-center font-bold text-slate-300 font-mono">${room.points}</td>
            <td class="px-5 py-3.5 text-center text-slate-400">${room.category || 'General'}</td>
            <td class="px-5 py-3.5 text-center">
                <button onclick="deleteAssignedRoom('${room.code}')" class="text-rose-500 hover:text-rose-400 bg-rose-500/5 hover:bg-rose-500/10 border border-rose-500/10 h-7 w-7 rounded-lg flex items-center justify-center transition duration-200 mx-auto">
                    <i data-lucide="trash-2" class="h-3.5 w-3.5 shrink-0"></i>
                </button>
            </td>
        `;
        tbody.appendChild(row);
    });
    
    lucide.createIcons();
}

// Prefill default suggest points on difficulty selection
function suggestPoints() {
    const diff = document.getElementById('room-difficulty').value;
    const ptsInput = document.getElementById('room-points');
    if (diff === 'easy') ptsInput.value = 10;
    else if (diff === 'medium') ptsInput.value = 20;
    else if (diff === 'hard') ptsInput.value = 50;
}

async function addAssignedRoom(e) {
    e.preventDefault();
    
    const title = document.getElementById('room-title').value.strip ? document.getElementById('room-title').value.strip() : document.getElementById('room-title').value;
    const code = document.getElementById('room-code').value.toLowerCase ? document.getElementById('room-code').value.toLowerCase().strip() : document.getElementById('room-code').value;
    const difficulty = document.getElementById('room-difficulty').value;
    const points = document.getElementById('room-points').value;
    const category = document.getElementById('room-category').value.strip ? document.getElementById('room-category').value.strip() : document.getElementById('room-category').value;
    
    showLoader('Assigning Room...');
    
    try {
        const res = await apiFetch('/api/rooms', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title, code, difficulty, points, category })
        });
        
        const payload = await res.json();
        if (payload.status === 'success') {
            showToast('success', 'Room Assigned Successfully', `Assigned: ${title}. Student scores updated!`);
            document.getElementById('add-room-form').reset();
            suggestPoints();
            
            // Re-fetch all data to ensure leaderboard and analytics are synchronized instantly
            await loadAllData(true);
        } else {
            showToast('error', 'Failed to Assign Room', payload.message || 'Server error.');
        }
    } catch (err) {
        console.error("Room addition failed:", err);
        showToast('error', 'API Network Error', 'Failed to reach backend REST API.');
    } finally {
        hideLoader();
    }
}

async function deleteAssignedRoom(code) {
    if (!confirm(`Are you sure you want to unassign and stop tracking the room code "${code}"?\nStudent scores will immediately update.`)) return;
    
    showLoader('Deleting Assignment...');
    
    try {
        const res = await apiFetch(`/api/rooms/${code}`, {
            method: 'DELETE'
        });
        
        const payload = await res.json();
        if (payload.status === 'success') {
            showToast('success', 'Room Assignment Removed', 'Syllabus room deleted. Student scores updated.');
            await loadAllData(true);
        } else {
            showToast('error', 'Failed to Delete Room', payload.message || 'Server error.');
        }
    } catch (err) {
        console.error("Room deletion failed:", err);
        showToast('error', 'API Network Error', 'Failed to reach backend REST API.');
    } finally {
        hideLoader();
    }
}

// ------------------ STUDENT REGISTRY VIEW RENDERER ------------------

function renderStudentsTable() {
    const tbody = document.getElementById('students-tbody');
    if (!tbody) return;
    
    tbody.innerHTML = '';
    document.getElementById('student-badge-count').textContent = `${studentsData.length} Students`;
    
    if (studentsData.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" class="text-center py-10 text-slate-500 text-xs">
                    <i data-lucide="info" class="h-8 w-8 mx-auto mb-2 text-slate-600 block"></i>
                    No registered students found. Register your first student on the left panel!
                </td>
            </tr>
        `;
        lucide.createIcons();
        return;
    }
    
    studentsData.forEach(student => {
        const regDate = new Date(student.added_at).toLocaleDateString();
        
        let syncStr = 'Never';
        if (student.last_sync) {
            const d = new Date(student.last_sync);
            syncStr = `${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
        }
        
        const avatarUrl = student.avatar || 'https://tryhackme-images.s3.amazonaws.com/user-avatars/default.png';
        
        const row = document.createElement('tr');
        row.className = "border-b border-slate-900/60 hover:bg-slate-900/10 transition-colors text-xs";
        row.innerHTML = `
            <td class="px-5 py-3">
                <img src="${avatarUrl}" alt="Avatar" class="h-8 w-8 rounded-lg bg-slate-800 border border-slate-700/60 object-cover shrink-0">
            </td>
            <td class="px-5 py-3 font-display font-semibold text-white">${student.name}</td>
            <td class="px-5 py-3 font-mono text-indigo-400">${student.username}</td>
            <td class="px-5 py-3 text-center text-slate-400">${regDate}</td>
            <td class="px-5 py-3 text-center text-slate-400 font-mono text-[10px]">${syncStr}</td>
            <td class="px-5 py-3 text-center">
                <div class="flex items-center justify-center space-x-2">
                    <button onclick="syncSingleStudent('${student.username}')" class="text-indigo-400 hover:text-indigo-300 bg-indigo-500/5 hover:bg-indigo-500/10 border border-indigo-500/10 h-7 w-7 rounded-lg flex items-center justify-center transition duration-200">
                        <i data-lucide="refresh-cw" class="h-3.5 w-3.5 shrink-0"></i>
                    </button>
                    <button onclick="deleteStudent('${student.username}')" class="text-rose-500 hover:text-rose-400 bg-rose-500/5 hover:bg-rose-500/10 border border-rose-500/10 h-7 w-7 rounded-lg flex items-center justify-center transition duration-200">
                        <i data-lucide="trash-2" class="h-3.5 w-3.5 shrink-0"></i>
                    </button>
                </div>
            </td>
        `;
        tbody.appendChild(row);
    });
    
    lucide.createIcons();
}

async function addStudent(e) {
    e.preventDefault();
    
    const name = document.getElementById('student-name').value.trim ? document.getElementById('student-name').value.trim() : document.getElementById('student-name').value;
    const username = document.getElementById('student-username').value.trim ? document.getElementById('student-username').value.trim() : document.getElementById('student-username').value;
    
    showLoader(`Validating TryHackMe username "${username}"...`);
    
    try {
        const res = await apiFetch('/api/students', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, username })
        });
        
        const payload = await res.json();
        if (payload.status === 'success') {
            showToast('success', 'Student Registered & Synced', `Registered: ${name} (Handle: ${username}). All progress retrieved!`);
            document.getElementById('add-student-form').reset();
            
            await loadAllData(true);
        } else {
            showToast('error', 'Registration Failed', payload.message || 'Could not validate username.');
        }
    } catch (err) {
        console.error("Student registration failed:", err);
        showToast('error', 'API Network Error', 'Failed to reach backend REST API.');
    } finally {
        hideLoader();
    }
}

async function deleteStudent(username) {
    if (!confirm(`Are you sure you want to delete and stop tracking student "${username}"?\nThis is destructive and deletes all cached stats.`)) return;
    
    showLoader('Deleting student...');
    
    try {
        const res = await apiFetch(`/api/students/${username}`, {
            method: 'DELETE'
        });
        
        const payload = await res.json();
        if (payload.status === 'success') {
            showToast('success', 'Student Deleted', `Removed ${username} from local database.`);
            await loadAllData(true);
        } else {
            showToast('error', 'Failed to Delete Student', payload.message || 'Server error.');
        }
    } catch (err) {
        console.error("Student deletion failed:", err);
        showToast('error', 'API Network Error', 'Failed to reach backend REST API.');
    } finally {
        hideLoader();
    }
}

// ------------------ GLOBAL SYNCHRONIZER ------------------

async function triggerSyncAll() {
    const btn = document.getElementById('sync-all-btn');
    const btnIcon = document.getElementById('sync-icon');
    const btnText = document.getElementById('sync-btn-text');
    
    // Disable elements and start rotation animation
    btn.disabled = true;
    btn.classList.add('opacity-70');
    btnIcon.classList.add('animate-spin');
    btnText.textContent = 'Syncing...';
    
    const indicator = document.getElementById('sync-indicator');
    indicator.className = "h-2.5 w-2.5 rounded-full bg-purple-500 status-dot-syncing animate-pulse";
    
    showLoader('Syncing all active student profiles...');
    
    try {
        const res = await apiFetch('/api/sync/all', {
            method: 'POST'
        });
        const payload = await res.json();
        
        if (payload.status === 'success') {
            showToast('success', 'Sync Successful', payload.message);
        } else if (payload.status === 'partial') {
            showToast('warning', 'Partial Sync Success', payload.details);
        } else {
            showToast('error', 'Sync Failed', payload.message || 'Scraper encountered a critical block.');
        }
        
        await loadAllData(true);
    } catch (err) {
        console.error("Sync all failed:", err);
        showToast('error', 'API Connection Failure', 'Could not start background sync on Flask.');
    } finally {
        // Reset buttons
        btn.disabled = false;
        btn.classList.remove('opacity-70');
        btnIcon.classList.remove('animate-spin');
        btnText.textContent = 'Sync All Profiles';
        
        hideLoader();
    }
}

async function syncSingleStudent(username) {
    showLoader(`Syncing "${username}"...`);
    try {
        const res = await apiFetch(`/api/sync/student/${username}`, {
            method: 'POST'
        });
        const payload = await res.json();
        
        if (payload.status === 'success') {
            showToast('success', 'Synchronized', `Successfully fetched stats for ${username}.`);
            await loadAllData(true);
        } else {
            showToast('error', 'Sync Failure', payload.message || 'TryHackMe returned an error.');
        }
    } catch (err) {
        console.error("Single sync failed:", err);
        showToast('error', 'Network Error', 'Failed to sync student.');
    } finally {
        hideLoader();
    }
}

// ------------------ DETAILED PROFILE MODAL MANAGER ------------------

function openStudentModal(username) {
    const student = studentsData.find(s => s.username.toLowerCase() === username.toLowerCase());
    if (!student) return;
    
    selectedStudent = student;
    
    // Populate simple info
    document.getElementById('modal-student-avatar').src = student.avatar || 'https://tryhackme-images.s3.amazonaws.com/user-avatars/default.png';
    document.getElementById('modal-student-name').textContent = student.name;
    document.getElementById('modal-student-username').textContent = student.username;
    
    document.getElementById('modal-stat-score').textContent = student.completion_score;
    document.getElementById('modal-stat-points').textContent = student.points.toLocaleString();
    document.getElementById('modal-stat-rank').textContent = student.rank;
    
    document.getElementById('modal-stat-streak').querySelector('span').textContent = student.streak;
    document.getElementById('modal-stat-level').textContent = student.level;
    
    // Syllabus progress bar
    const totalRooms = roomsData.length;
    const completedCount = student.completed_rooms ? student.completed_rooms.length : 0;
    const progressPct = totalRooms > 0 ? Math.round((completedCount / totalRooms) * 100) : 0;
    
    document.getElementById('modal-stat-progress-pct').textContent = `${progressPct}%`;
    document.getElementById('modal-stat-progress-bar').style.width = `${progressPct}%`;
    
    // Format Last Sync
    if (student.last_sync) {
        const d = new Date(student.last_sync);
        document.getElementById('modal-last-sync').textContent = `Last Synced: ${d.toLocaleDateString()} ${d.toLocaleTimeString()}`;
    } else {
        document.getElementById('modal-last-sync').textContent = "Last Synced: Never";
    }
    
    // Map completed assigned rooms vs pending assigned rooms
    const completedList = document.getElementById('modal-completed-list');
    const pendingList = document.getElementById('modal-pending-list');
    
    completedList.innerHTML = '';
    pendingList.innerHTML = '';
    
    const completedCodes = new Set((student.completed_rooms || []).map(r => r.code.toLowerCase()));
    
    let compCount = 0;
    let pendCount = 0;
    
    roomsData.forEach(room => {
        const code = room.code.toLowerCase();
        
        let diffClass = "diff-badge-easy";
        if (room.difficulty === 'medium') diffClass = "diff-badge-medium";
        else if (room.difficulty === 'hard') diffClass = "diff-badge-hard";
        
        const li = document.createElement('li');
        li.className = "bg-slate-900/60 border border-slate-800/80 rounded-xl p-3 flex flex-col justify-between space-y-2 hover:border-slate-700/60 transition-colors";
        
        if (completedCodes.has(code)) {
            compCount++;
            // Fetch the scraped completion date if available
            const compDetail = student.completed_rooms.find(r => r.code.toLowerCase() === code);
            let compDateStr = '';
            if (compDetail && compDetail.date_completed) {
                const cd = new Date(compDetail.date_completed);
                compDateStr = `<span class="text-[9px] text-slate-500 font-mono leading-none">${cd.toLocaleDateString()}</span>`;
            }
            
            li.innerHTML = `
                <div class="flex items-start justify-between">
                    <span class="text-xs font-semibold text-white leading-snug">${room.title}</span>
                    <span class="px-2 py-0.5 rounded text-[8px] uppercase font-bold tracking-wider ${diffClass}">${room.difficulty}</span>
                </div>
                <div class="flex items-center justify-between">
                    <span class="text-[10px] text-slate-400 font-mono flex items-center"><i data-lucide="plus" class="h-3 w-3 inline text-emerald-400 mr-0.5"></i> ${room.points} Pts</span>
                    ${compDateStr}
                </div>
            `;
            completedList.appendChild(li);
        } else {
            pendCount++;
            li.innerHTML = `
                <div class="flex items-start justify-between">
                    <span class="text-xs font-semibold text-slate-300 leading-snug">${room.title}</span>
                    <span class="px-2 py-0.5 rounded text-[8px] uppercase font-bold tracking-wider ${diffClass}">${room.difficulty}</span>
                </div>
                <div class="flex items-center justify-between">
                    <span class="text-[10px] text-slate-400 font-mono">${room.points} Pts</span>
                    <span class="px-2 py-0.5 bg-orange-500/10 border border-orange-500/20 text-orange-400 font-bold font-display uppercase tracking-wider text-[8px] rounded">Pending</span>
                </div>
            `;
            pendingList.appendChild(li);
        }
    });
    
    document.getElementById('modal-completed-badge').textContent = compCount;
    document.getElementById('modal-pending-badge').textContent = pendCount;
    
    if (compCount === 0) {
        completedList.innerHTML = `<div class="text-center py-6 text-slate-600 text-xs font-medium">No rooms completed yet.</div>`;
    }
    if (pendCount === 0) {
        pendingList.innerHTML = `<div class="text-center py-6 text-emerald-500/50 text-xs font-bold uppercase tracking-wider">All syllabus labs complete!</div>`;
    }
    
    // Animate Modal Open
    const modal = document.getElementById('student-modal');
    const container = document.getElementById('student-modal-container');
    
    modal.classList.remove('hidden');
    // Force redraw layout
    modal.offsetHeight; 
    
    modal.classList.remove('opacity-0');
    container.classList.remove('scale-95');
    
    lucide.createIcons();
}

function closeStudentModal() {
    const modal = document.getElementById('student-modal');
    const container = document.getElementById('student-modal-container');
    
    modal.classList.add('opacity-0');
    container.classList.add('scale-95');
    
    // Wait for transition to complete
    setTimeout(() => {
        modal.classList.add('hidden');
        selectedStudent = null;
    }, 300);
}

// Resync a specific student directly from the inspect detail sheet
async function syncStudentFromModal() {
    if (!selectedStudent) return;
    
    const syncBtn = document.getElementById('modal-sync-btn');
    const syncIcon = document.getElementById('modal-sync-icon');
    
    syncBtn.disabled = true;
    syncIcon.classList.add('animate-spin');
    
    try {
        const res = await apiFetch(`/api/sync/student/${selectedStudent.username}`, {
            method: 'POST'
        });
        const payload = await res.json();
        
        if (payload.status === 'success') {
            showToast('success', 'Synchronized', `Fetched updated statistics successfully.`);
            
            // Reload all underlying caches
            await loadAllData(true);
            
            // Re-open/refresh modal to show updated stats
            openStudentModal(selectedStudent.username);
        } else {
            showToast('error', 'Sync Failure', payload.message || 'Server encountered scraping block.');
        }
    } catch (err) {
        console.error("Modal sync failed:", err);
        showToast('error', 'API Network Error', 'Failed to run single sync.');
    } finally {
        syncBtn.disabled = false;
        syncIcon.classList.remove('animate-spin');
    }
}

// ------------------ GLOBAL TOAST NOTIFICATION CONTROLLER ------------------

let toastTimeout = null;

function showToast(type, title, message) {
    const toast = document.getElementById('alert-toast');
    const iconContainer = document.getElementById('toast-icon-container');
    const titleEl = document.getElementById('toast-title');
    const msgEl = document.getElementById('toast-msg');
    
    // Reset any ongoing timers
    if (toastTimeout) {
        clearTimeout(toastTimeout);
    }
    
    // 1. Theme configuration based on notification type
    let colorClass = "bg-slate-900 border-indigo-500/30 shadow-indigo-950/20";
    let iconHTML = '';
    
    if (type === 'success') {
        colorClass = "bg-slate-900 border-emerald-500/30 shadow-emerald-950/20";
        iconHTML = `<div class="bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 h-8 w-8 rounded-lg flex items-center justify-center shadow-inner"><i data-lucide="check-circle-2" class="h-4 w-4"></i></div>`;
    } else if (type === 'error') {
        colorClass = "bg-slate-900 border-rose-500/30 shadow-rose-950/20";
        iconHTML = `<div class="bg-rose-500/10 border border-rose-500/20 text-rose-400 h-8 w-8 rounded-lg flex items-center justify-center shadow-inner"><i data-lucide="x-circle" class="h-4 w-4"></i></div>`;
    } else if (type === 'warning') {
        colorClass = "bg-slate-900 border-amber-500/30 shadow-amber-950/20";
        iconHTML = `<div class="bg-amber-500/10 border border-amber-500/20 text-amber-400 h-8 w-8 rounded-lg flex items-center justify-center shadow-inner"><i data-lucide="alert-triangle" class="h-4 w-4"></i></div>`;
    } else {
        iconHTML = `<div class="bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 h-8 w-8 rounded-lg flex items-center justify-center shadow-inner"><i data-lucide="bell" class="h-4 w-4"></i></div>`;
    }
    
    toast.className = `fixed bottom-8 right-8 z-50 transform transition duration-300 flex items-center space-x-3 px-6 py-4 rounded-xl border shadow-2xl max-w-sm ${colorClass}`;
    iconContainer.innerHTML = iconHTML;
    titleEl.textContent = title;
    msgEl.textContent = message;
    
    // Inject Lucide icons dynamically
    lucide.createIcons();
    
    // 2. Animate toast overlay slide-in
    toast.classList.remove('translate-y-12', 'opacity-0', 'pointer-events-none');
    
    // 3. Set slide-out timer (dismiss after 4.5 seconds)
    toastTimeout = setTimeout(() => {
        toast.classList.add('translate-y-12', 'opacity-0', 'pointer-events-none');
    }, 4500);
}

// ------------------ GLOBAL LOADING OVERLAYS ------------------

function showLoader(message = 'Synchronizing Profiles...') {
    const loader = document.getElementById('global-loader');
    const msg = document.getElementById('loader-msg');
    
    msg.textContent = message;
    loader.classList.remove('hidden');
    // Force redraw
    loader.offsetHeight;
    loader.classList.remove('opacity-0');
}

function hideLoader() {
    const loader = document.getElementById('global-loader');
    loader.classList.add('opacity-0');
    setTimeout(() => {
        loader.classList.add('hidden');
    }, 300);
}

// ------------------ ADMINISTRATIVE PASSCODE AUTH HANDLERS ------------------

// Toggle password visibility inside login modal
function togglePasscodeVisibility() {
    const input = document.getElementById('admin-passcode');
    const eye = document.getElementById('passcode-eye');
    if (!input || !eye) return;
    if (input.type === 'password') {
        input.type = 'text';
        eye.setAttribute('data-lucide', 'eye-off');
    } else {
        input.type = 'password';
        eye.setAttribute('data-lucide', 'eye');
    }
    lucide.createIcons();
}

// Open the administrative passcode prompt modal
function openAdminLoginModal() {
    const modal = document.getElementById('admin-login-modal');
    const container = document.getElementById('admin-login-container');
    const passcode = document.getElementById('admin-passcode');
    
    if (!modal || !container || !passcode) return;
    
    passcode.value = '';
    modal.classList.remove('hidden');
    // Force redraw layout
    modal.offsetHeight; 
    
    modal.classList.remove('opacity-0');
    container.classList.remove('scale-95');
    passcode.focus();
    
    lucide.createIcons();
}

// Close the passcode modal and reset route
function closeAdminLoginModal() {
    const modal = document.getElementById('admin-login-modal');
    const container = document.getElementById('admin-login-container');
    
    if (!modal || !container) return;
    
    modal.classList.add('opacity-0');
    container.classList.add('scale-95');
    
    setTimeout(() => {
        modal.classList.add('hidden');
    }, 300);
    
    // Redirect browser URL back to public root
    if (window.location.pathname.startsWith('/admin')) {
        window.history.pushState({}, '', '/');
    }
}

// Submit and verify passcode
async function submitAdminPasscode(e) {
    e.preventDefault();
    const inputEl = document.getElementById('admin-passcode');
    if (!inputEl) return;
    const passcode = inputEl.value.trim ? inputEl.value.trim() : inputEl.value;
    const btn = document.getElementById('login-submit-btn');
    
    if (btn) {
        btn.disabled = true;
        btn.classList.add('opacity-70');
    }
    
    try {
        const res = await fetch('/api/auth/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ passcode })
        });
        
        if (res.status === 200) {
            localStorage.setItem('admin_passcode', passcode);
            setAdminState(true);
            closeAdminLoginModal();
            showToast('success', 'Authentication Successful', 'Welcome back, Administrator!');
            
            // Redirect URL to admin root
            window.history.pushState({}, '', '/admin');
            
            // Load and switch to admin dashboard
            switchTab('dashboard');
            await loadAllData();
        } else {
            showToast('error', 'Authentication Failed', 'Invalid administrative passcode entered.');
            
            // Add shake animation to card container
            const container = document.getElementById('admin-login-container');
            if (container) {
                container.classList.add('animate-shake');
                setTimeout(() => container.classList.remove('animate-shake'), 500);
            }
        }
    } catch (err) {
        console.error("Auth submit failed:", err);
        showToast('error', 'API Network Error', 'Failed to connect to backend verification API.');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.classList.remove('opacity-70');
        }
    }
}

// Log out and lock down admin view
function logoutAdmin() {
    localStorage.removeItem('admin_passcode');
    setAdminState(false);
    showToast('success', 'Logged Out', 'Administrative session cleared successfully.');
    
    // Redirect browser URL back to public root
    window.history.pushState({}, '', '/');
    
    switchTab('leaderboard');
    loadAllData(true);
}

