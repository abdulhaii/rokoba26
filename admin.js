// TODO: Replace with your Firebase project configuration
// MUST MATCH app.js CONFIG
const firebaseConfig = {
    apiKey: "AIzaSyCUP-Wtuul34IC5yn1cIp19Cq8egNovlpE",
    authDomain: "persistent-counter-amhk2.firebaseapp.com",
    databaseURL: "https://persistent-counter-amhk2-default-rtdb.firebaseio.com",
    projectId: "persistent-counter-amhk2",
    storageBucket: "persistent-counter-amhk2.firebasestorage.app",
    messagingSenderId: "654229224994",
    appId: "1:654229224994:web:e1b76558f6cf96ff9a947b"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const auth = firebase.auth();

// DOM Elements
const loginSection = document.getElementById('login-section');
const dashboardSection = document.getElementById('dashboard-section');
const emailInput = document.getElementById('admin-email');
const passwordInput = document.getElementById('admin-password');
const loginBtn = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');
const loginError = document.getElementById('login-error');
const usersList = document.getElementById('users-list');
const cityFilter = document.getElementById('admin-city-filter');

// Filter Checkboxes
const filterPassengers = document.getElementById('filter-passengers');
const filterDrivers = document.getElementById('filter-drivers');
const filterYellow = document.getElementById('filter-yellow');
const filterIveco = document.getElementById('filter-iveco');

let allUsers = {};
let bannedUsers = {};
let map;
let markers = {};

// Icons
const yellowTaxiIcon = L.icon({
    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-gold.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

const ivecoIcon = L.icon({
    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-violet.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

const passengerIcon = L.icon({
    iconUrl: 'https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-green.png',
    shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png',
    iconSize: [25, 41],
    iconAnchor: [12, 41],
    popupAnchor: [1, -34],
    shadowSize: [41, 41]
});

// Auth State Listener
auth.onAuthStateChanged((user) => {
    if (user) {
        loginSection.style.display = 'none';
        dashboardSection.style.display = 'block';

        // Init Map if not already
        if (!map) {
            // Force layout calculation
            dashboardSection.offsetHeight;
            initAdminMap();
        }

        startListening();
    } else {
        loginSection.style.display = 'block';
        dashboardSection.style.display = 'none';
        usersList.innerHTML = '';
        allUsers = {};
    }
});

function initAdminMap() {
    map = L.map('admin-map').setView([32.8872, 13.1913], 10);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    // Fix for map rendering in hidden div
    setTimeout(() => {
        map.invalidateSize();
    }, 100);
}

// Login
loginBtn.addEventListener('click', () => {
    const email = emailInput.value;
    const password = passwordInput.value;

    loginError.style.display = 'none';
    loginBtn.innerText = 'جاري الدخول...';

    auth.signInWithEmailAndPassword(email, password)
        .catch((error) => {
            console.error(error);
            loginError.innerText = "خطأ في البريد أو كلمة المرور";
            loginError.style.display = 'block';
        })
        .finally(() => {
            loginBtn.innerText = 'دخول';
        });
});

// Logout
logoutBtn.addEventListener('click', () => {
    auth.signOut();
});

// Data Logic
function startListening() {
    // Connection Status Monitoring
    const connectedRef = db.ref(".info/connected");
    connectedRef.on("value", (snap) => {
        if (snap.val() === true) {
            // Connected
            const statusEl = document.getElementById('users-list').querySelector('h3');
            if (statusEl && statusEl.innerText === 'جاري التحميل...') {
                console.log("Firebase Connected");
            }
        } else {
            // Disconnected
            console.log("Firebase Disconnected");
            usersList.innerHTML = '<div class="user-card"><h3 style="color:red">غير متصل بالخادم... تحقق من الإنترنت</h3></div>';
        }
    });

    db.ref('locations').on('value', (snapshot) => {
        allUsers = snapshot.val() || {};
        renderData();
    }, (error) => {
        console.error("Error reading locations:", error);
        usersList.innerHTML = `<div class="user-card"><h3 style="color:red">خطأ في القراءة: ${error.message}</h3></div>`;
    });

    // Listen to blacklist
    db.ref('blacklist').on('value', (snapshot) => {
        blacklist = snapshot.val() || {};
        // If currently viewing blacklist, re-render
        if (cityFilter.value === 'blacklist') {
            renderData();
        }
    });

    // Listen to banned_users (Persistent Bans)
    db.ref('banned_users').on('value', (snapshot) => {
        bannedUsers = snapshot.val() || {};
        renderData();
    });
}

// Event Listeners for Filters
cityFilter.addEventListener('change', () => {
    if (map) {
        const coords = {
            tripoli: [32.8872, 13.1913],
            benghazi: [32.1177, 20.0875],
            misrata: [32.3754, 15.0925],
            zawiya: [32.7522, 12.7278],
            sebha: [27.0377, 14.4283]
        };
        if (cityFilter.value !== 'all' && coords[cityFilter.value]) {
            map.setView(coords[cityFilter.value], 12);
        }
    }
    renderData();
});

[filterPassengers, filterDrivers, filterYellow, filterIveco].forEach(el => {
    el.addEventListener('change', renderData);
});

function renderData() {
    usersList.innerHTML = '';

    // Clear Map Markers
    Object.keys(markers).forEach(key => map.removeLayer(markers[key]));
    markers = {};

    // Check if Blacklist View is selected
    if (cityFilter.value === 'blacklist') {
        renderBlacklist();
        return;
    }

    // Merge Banned Users with Active Users
    let displayUsers = { ...allUsers };
    Object.keys(bannedUsers).forEach(key => {
        const banned = bannedUsers[key];
        if (!displayUsers[key]) {
            // Offline Banned User
            displayUsers[key] = {
                type: banned.userType || 'unknown',
                city: banned.userCity || 'unknown',
                status: 'banned',
                displayId: banned.displayId || key,
                lat: 32.90, // Default location (Tripoli Water)
                lng: 13.18,
                isOffline: true
            };
        } else {
            // Online Banned User - Ensure status is banned
            displayUsers[key].status = 'banned';
        }
    });

    if (Object.keys(displayUsers).length === 0) {
        usersList.innerHTML = '<div class="user-card"><h3>لا يوجد مستخدمين حالياً</h3></div>';
        return;
    }

    Object.keys(displayUsers).forEach(key => {
        const user = displayUsers[key];

        // 1. City Filter
        if (cityFilter.value === 'banned') {
            if (user.status !== 'banned') return;
        } else if (cityFilter.value !== 'all' && user.city !== cityFilter.value) {
            return;
        }

        // 2. Role/Type Filter
        const type = user.type || '';
        const isDriver = type.includes('driver');
        const isPassenger = type.includes('passenger');
        const isYellow = type.includes('yellow');
        const isIveco = type.includes('iveco');

        if (isDriver && !filterDrivers.checked) return;
        if (isPassenger && !filterPassengers.checked) return;
        if (isYellow && !filterYellow.checked) return;
        if (isIveco && !filterIveco.checked) return;

        // Render to List
        renderUserCard(key, user);

        // Render to Map
        if (map) {
            let icon = passengerIcon;
            if (user.type === 'driver_yellow') icon = yellowTaxiIcon;
            if (user.type === 'driver_iveco') icon = ivecoIcon;

            // Banned User Visuals
            const displayName = user.displayName || 'مستخدم';
            let popupContent = `
                <b>${displayName}</b><br>
                <small>${user.displayId || key}</small><br>
                ${getTypeLabel(user.type)}<br>
                ${getCityName(user.city)}
            `;

            if (user.status === 'banned') {
                popupContent = `
                    <b style="color:red">محظور (BANNED)</b><br>
                    <b>${displayName}</b><br>
                    ${user.isOffline ? '<b style="color:gray">(Offline)</b><br>' : ''}
                    <small>${user.displayId || key}</small>
                `;
            }

            const marker = L.marker([user.lat, user.lng], { icon: icon })
                .addTo(map)
                .bindPopup(popupContent);

            // Open popup if banned to make it obvious
            if (user.status === 'banned') {
                marker.openPopup();
            }

            markers[key] = marker;
        }
    });
}

function getTypeLabel(type) {
    if (type === 'driver_yellow') return 'سائق (تاكسي صفراء)';
    if (type === 'driver_iveco') return 'سائق (أفيكو)';
    if (type === 'passenger_yellow') return 'راكب (تاكسي صفراء)';
    if (type === 'passenger_iveco') return 'راكب (أفيكو)';
    return type;
}

function renderUserCard(key, user) {
    const userCard = document.createElement('div');
    userCard.className = 'user-card';

    const statusLabel = user.status === 'banned'
        ? (user.isOffline ? '<span style="color:red">(محظور - غير متصل)</span>' : '<span style="color:red">(محظور)</span>')
        : '<span style="color:green">(نشط)</span>';
    const cityLabel = getCityName(user.city);
    const displayId = user.displayId || key;
    const displayName = user.displayName || 'مستخدم غير معروف';
    const photoHTML = user.photoURL ? `<img src="${user.photoURL}" style="width: 30px; height: 30px; border-radius: 50%; vertical-align: middle; margin-left: 5px;">` : '';

    userCard.innerHTML = `
        <div style="text-align: right;">
            <h3>${photoHTML} ${displayName} <small style="font-size: 0.8rem; color: #ccc;">(${getTypeLabel(user.type)})</small></h3>
            <p>المدينة: ${cityLabel}</p>
            <p>الحالة: ${statusLabel}</p>
            <p style="font-size: 0.8rem; color: #ccc;">ID: ${displayId}</p>
        </div>
        <div style="display: flex; gap: 0.5rem;">
            ${user.status !== 'banned' ?
            `<button onclick="banUser('${key}')" class="btn btn-danger" style="background: #f59e0b;">حظر</button>` :
            `<button onclick="unbanUser('${key}')" class="btn btn-primary" style="width: auto;">فك الحظر</button>`
        }
            <button onclick="deleteUser('${key}')" class="btn btn-danger">حذف</button>
        </div>
    `;

    usersList.appendChild(userCard);
}

function getCityName(cityKey) {
    const names = {
        tripoli: 'طرابلس',
        benghazi: 'بنغازي',
        misrata: 'مصراتة',
        zawiya: 'الزاوية',
        sebha: 'سبها'
    };
    return names[cityKey] || cityKey;
}

window.banUser = function (userId) {
    if (confirm('هل أنت متأكد من حظر هذا المستخدم؟')) {
        const user = allUsers[userId] || {};

        // Persistent Ban
        db.ref('banned_users/' + userId).set({
            timestamp: Date.now(),
            adminId: auth.currentUser ? auth.currentUser.email : 'unknown',
            banType: 'manual_ban', // Renamed to avoid conflict with user type
            userType: user.type || 'unknown',
            userCity: user.city || 'unknown',
            displayName: user.displayName || 'Unknown',
            photoURL: user.photoURL || null,
            displayId: user.displayId || userId
        });

        // Move to Tripoli Water and set status to banned (Visual only)
        db.ref('locations/' + userId).update({
            status: 'banned',
            lat: 32.90,
            lng: 13.18
        });
    }
};

window.unbanUser = function (userId) {
    // Remove from persistent ban list
    db.ref('banned_users/' + userId).remove();

    // Reset status in locations
    db.ref('locations/' + userId + '/status').set('active');
};

let targetUserId = null;
const deleteModal = document.getElementById('delete-modal');

window.deleteUser = function (userId) {
    targetUserId = userId;
    deleteModal.style.display = 'flex';
};

window.closeDeleteModal = function () {
    deleteModal.style.display = 'none';
    targetUserId = null;
};

window.confirmSanction = function (duration) {
    if (!targetUserId) return;

    if (duration === 'forever') {
        if (confirm('هل أنت متأكد من حذف هذا المستخدم نهائياً؟ سيتم إضافته للقائمة السوداء.')) {
            // Add to Blacklist
            db.ref('blacklist/' + targetUserId).set({
                timestamp: Date.now(),
                adminId: auth.currentUser ? auth.currentUser.email : 'unknown'
            });

            // Remove from locations
            db.ref('locations/' + targetUserId).remove();
        }
    } else {
        // Timed Ban
        const minutes = duration;
        const expiresAt = Date.now() + (minutes * 60 * 1000);
        const user = allUsers[targetUserId] || {};

        // Persistent Timed Ban
        db.ref('banned_users/' + targetUserId).set({
            timestamp: Date.now(),
            adminId: auth.currentUser ? auth.currentUser.email : 'unknown',
            banType: 'timed_ban',
            expiresAt: expiresAt,
            userType: user.type || 'unknown',
            userCity: user.city || 'unknown',
            displayName: user.displayName || 'Unknown',
            photoURL: user.photoURL || null,
            displayId: user.displayId || targetUserId
        });

        db.ref('locations/' + targetUserId).update({
            status: 'banned',
            banExpires: expiresAt,
            lat: 32.90, // Move to water
            lng: 13.18
        });
    }

    closeDeleteModal();
};

// Blacklist Management
let blacklist = {};



function renderBlacklist() {
    if (Object.keys(blacklist).length === 0) {
        usersList.innerHTML = '<div class="user-card"><h3>القائمة السوداء فارغة ✅</h3></div>';
        return;
    }

    Object.keys(blacklist).forEach(key => {
        const item = blacklist[key];
        const userCard = document.createElement('div');
        userCard.className = 'user-card';
        userCard.style.border = '1px solid #ef4444';

        userCard.innerHTML = `
            <div style="text-align: right;">
                <h3 style="color: #ef4444;">مستخدم محظور نهائياً 🚫</h3>
                <p>ID: ${key}</p>
                <p style="font-size: 0.8rem; color: #ccc;">تاريخ الحظر: ${new Date(item.timestamp).toLocaleString()}</p>
            </div>
            <div>
                <button onclick="removeFromBlacklist('${key}')" class="btn btn-primary">رفع الحظر</button>
            </div>
        `;
        usersList.appendChild(userCard);
    });
}

window.removeFromBlacklist = function (userId) {
    if (confirm('هل تريد رفع الحظر النهائي عن هذا المستخدم؟ سيتمكن من الدخول مجدداً.')) {
        db.ref('blacklist/' + userId).remove();
    }
};
