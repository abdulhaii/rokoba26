// TODO: Replace with your Firebase project configuration
// Get this from: https://console.firebase.google.com/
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

// State
let userRole = null;
let userCity = null;
let userId = null; // Will be set from Google Auth

let map;
let markers = {};
let myMarker;

// City Coordinates
const cityCoords = {
    tripoli: [32.8872, 13.1913],
    benghazi: [32.1177, 20.0875],
    misrata: [32.3754, 15.0925],
    zawiya: [32.7522, 12.7278],
    sebha: [27.0377, 14.4283]
};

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

// DOM Elements
const modalOverlay = document.getElementById('modal-overlay');
const startBtn = document.getElementById('start-btn');
const citySelect = document.getElementById('city-select');
const roleSelect = document.getElementById('role-select');
const statusIndicator = document.getElementById('status-indicator');
const statusText = document.getElementById('status-text');

const googleSigninBtn = document.getElementById('google-signin-btn');

// Auth Listener
auth.onAuthStateChanged((user) => {
    if (user) {
        userId = user.uid;
        console.log("User logged in:", userId);
        googleSigninBtn.style.display = 'none';
        startBtn.style.display = 'block';
    } else {
        userId = null;
        console.log("User logged out");
        googleSigninBtn.style.display = 'flex';
        startBtn.style.display = 'none';
    }
});

// Google Sign-In
googleSigninBtn.addEventListener('click', () => {
    const provider = new firebase.auth.GoogleAuthProvider();
    auth.signInWithPopup(provider).catch((error) => {
        console.error("Login Failed:", error);
        alert("فشل تسجيل الدخول: " + error.message);
    });
});

// Event Listeners
startBtn.addEventListener('click', () => {
    userCity = citySelect.value;
    userRole = roleSelect.value;

    // Check Blacklist First
    db.ref('blacklist/' + userId).once('value').then((snapshot) => {
        if (snapshot.exists()) {
            alert("عذراً، تم حظر هذا الجهاز من استخدام التطبيق نهائياً.");
            return;
        }

        // Check Persistent Ban
        db.ref('banned_users/' + userId).once('value').then((banSnap) => {
            let initialStatus = 'active';

            if (banSnap.exists()) {
                const banData = banSnap.val();
                // Check if timed ban expired
                if (banData.expiresAt && Date.now() > banData.expiresAt) {
                    // Auto unban
                    db.ref('banned_users/' + userId).remove();
                } else {
                    // User is banned but allowed to enter (Restricted Mode)
                    initialStatus = 'banned';
                }
            }

            // Check Prayer Times BEFORE entering
            fetchPrayerTimes().then(isLocked => {
                if (isLocked) return; // Stop if locked

                modalOverlay.style.display = 'none';
                statusIndicator.style.display = 'flex';

                initMap(initialStatus);
                startTracking();
            });
        });
    });
});

// Logout Logic
document.getElementById('user-logout-btn').addEventListener('click', () => {
    if (confirm('هل تريد الخروج وإيقاف التتبع؟')) {
        // Remove user from Firebase
        db.ref('locations/' + userId).remove()
            .then(() => {
                window.location.reload();
            })
            .catch((err) => {
                console.error(err);
                window.location.reload();
            });
    }
});

function initMap(initialStatus = 'active') {
    const center = cityCoords[userCity] || cityCoords.tripoli;
    map = L.map('map').setView(center, 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    // Set initial status and basic info
    const user = auth.currentUser;
    db.ref('locations/' + userId).update({
        status: initialStatus,
        type: userRole,
        city: userCity,
        displayName: user ? user.displayName : 'Unknown',
        photoURL: user ? user.photoURL : null,
        timestamp: firebase.database.ServerValue.TIMESTAMP
    });

    listenForUpdates(); // Ensure we listen for updates too
}

function getMyIcon() {
    if (userRole === 'driver_yellow') return yellowTaxiIcon;
    if (userRole === 'driver_iveco') return ivecoIcon;
    return passengerIcon;
}

function startTracking() {
    if (!navigator.geolocation) {
        alert("المتصفح لا يدعم تحديد الموقع");
        return;
    }

    // Check status and expiration
    db.ref('locations/' + userId).on('value', (snap) => {
        const data = snap.val();
        if (!data) return; // User might be deleted

        if (data.status === 'banned') {
            // Check if ban expired
            if (data.banExpires && Date.now() > data.banExpires) {
                // Auto Unban
                db.ref('locations/' + userId).update({
                    status: 'active',
                    banExpires: null
                });
                return; // Will trigger listener again with active status
            }

            statusText.innerText = "محظور";
            statusText.style.color = "red";
            // Stop updating location if banned
            return;
        } else {
            statusText.innerText = "متصل";
            statusText.style.color = "green";
        }
    });

    // Listen for Blacklist addition while active
    db.ref('blacklist/' + userId).on('value', (snap) => {
        if (snap.exists()) {
            alert("تم حظرك نهائياً من قبل المسؤول.");
            window.location.reload();
        }
    });

    // Listen for Persistent Ban while active
    db.ref('banned_users/' + userId).on('value', (snap) => {
        if (snap.exists()) {
            const banData = snap.val();
            if (banData.expiresAt && Date.now() > banData.expiresAt) {
                return; // Expired
            }
            // Update status to banned instead of reloading
            db.ref('locations/' + userId + '/status').set('banned');
        }
    });

    navigator.geolocation.watchPosition(
        (position) => {
            // Double check status locally before sending
            if (statusText.innerText === "محظور") return;

            const lat = position.coords.latitude;
            const lng = position.coords.longitude;

            // Update my marker
            if (myMarker) {
                myMarker.setLatLng([lat, lng]);
            } else {
                myMarker = L.marker([lat, lng], { icon: getMyIcon() }).addTo(map)
                    .bindPopup(`أنت هنا (${userId})`).openPopup();

                // Center map on first location fix
                map.setView([lat, lng], 15);
            }

            // Update Firebase
            updateLocationInFirebase(lat, lng);
        },
        (error) => {
            console.error("Error getting location:", error);
            statusText.innerText = "خطأ في الموقع";
            statusText.style.color = "red";
        },
        {
            enableHighAccuracy: true,
            maximumAge: 30000,
            timeout: 27000
        }
    );
}

function updateLocationInFirebase(lat, lng) {
    // Use update instead of set to avoid overwriting status if it changes elsewhere
    // Also, ensure we set status to 'active' only if it's not already set (handled by init or manual check)
    // But for simplicity, we will just update lat/lng/timestamp here.
    // We assume 'status' is managed separately or set initially.

    const updates = {
        type: userRole,
        city: userCity,
        lat: lat,
        lng: lng,
        timestamp: firebase.database.ServerValue.TIMESTAMP,
        displayId: userId
    };

    // Only set status to active if we are sure we are not banned. 
    // Since we check before calling this, we can safely assume we are active.
    // BUT, to be safe against race conditions, let's NOT send status here.
    // We will set status='active' ONCE when entering the map.

    db.ref('locations/' + userId).update(updates).catch(err => {
        console.error("Firebase Write Error:", err);
    });
}

function listenForUpdates() {
    db.ref('locations').on('value', (snapshot) => {
        const users = snapshot.val();
        if (!users) return;

        // Clear markers that are no longer in the database
        Object.keys(markers).forEach(key => {
            if (!users[key] || users[key].city !== userCity || users[key].status !== 'active') {
                map.removeLayer(markers[key]);
                delete markers[key];
            }
        });

        Object.keys(users).forEach(key => {
            const user = users[key];

            // Filter logic
            if (key === userId) return; // Skip self
            if (user.city !== userCity) return; // Skip other cities
            if (user.status !== 'active') return; // Skip banned

            let shouldShow = false;
            let icon = passengerIcon;
            let popupText = '';

            // Matching Logic
            if (userRole === 'passenger_yellow' && user.type === 'driver_yellow') {
                shouldShow = true;
                icon = yellowTaxiIcon;
                popupText = `تاكسي صفراء (${user.displayId})`;
            } else if (userRole === 'passenger_iveco' && user.type === 'driver_iveco') {
                shouldShow = true;
                icon = ivecoIcon;
                popupText = `أفيكو (${user.displayId})`;
            } else if (userRole === 'driver_yellow' && user.type === 'passenger_yellow') {
                shouldShow = true;
                icon = passengerIcon;
                popupText = `راكب (${user.displayId})`;
            } else if (userRole === 'driver_iveco' && user.type === 'passenger_iveco') {
                shouldShow = true;
                icon = passengerIcon;
                popupText = `راكب (${user.displayId})`;
            }

            if (shouldShow) {
                if (markers[key]) {
                    markers[key].setLatLng([user.lat, user.lng]);
                } else {
                    markers[key] = L.marker([user.lat, user.lng], { icon: icon })
                        .addTo(map)
                        .bindPopup(popupText);
                }
            }
        });
    });
}

// Handle disconnect
window.addEventListener('beforeunload', () => {
    // Optional: Remove user on close. 
    // Better: Use onDisconnect() for cleaner removal if internet cuts
    db.ref('locations/' + userId).onDisconnect().remove();
});

// Prayer Time Logic
const prayerModal = document.getElementById('prayer-modal');
const prayerNameEl = document.getElementById('prayer-name');

function fetchPrayerTimes() {
    return new Promise((resolve) => {
        if (!userCity || !cityCoords[userCity]) {
            resolve(false);
            return;
        }

        const [lat, lng] = cityCoords[userCity];
        const date = new Date();
        const day = String(date.getDate()).padStart(2, '0');
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const year = date.getFullYear();
        const dateString = `${day}-${month}-${year}`;

        console.log(`Fetching prayer times for ${userCity} at ${dateString}`);

        fetch(`https://api.aladhan.com/v1/timings/${dateString}?latitude=${lat}&longitude=${lng}&method=5`)
            .then(response => response.json())
            .then(data => {
                console.log("Prayer Data:", data);

                if (data.code !== 200 || !data.data || !data.data.timings) {
                    console.error("API Error:", data);
                    // alert("خطأ من المصدر: " + (data.data || "بيانات غير صالحة"));
                    resolve(false);
                    return;
                }

                const locked = checkPrayerLockout(data.data.timings);
                resolve(locked);
            })
            .catch(err => {
                console.error("Error fetching prayer times:", err);
                // alert("خطأ في الاتصال: " + err.message);
                resolve(false); // Allow entry on error
            });
    });
}

function checkPrayerLockout(timings) {
    const now = new Date();
    const currentTime = now.getHours() * 60 + now.getMinutes();

    const prayers = [
        { name: 'Fajr', ar: 'صلاة الفجر', duration: 120 },
        { name: 'Dhuhr', ar: 'صلاة الظهر', duration: 30 },
        { name: 'Asr', ar: 'صلاة العصر', duration: 30 },
        { name: 'Maghrib', ar: 'صلاة المغرب', duration: 20 },
        { name: 'Isha', ar: 'صلاة العشاء', duration: 180 }
    ];
    for (const prayer of prayers) {
        const timeStr = timings[prayer.name]; // "HH:MM"
        if (!timeStr) continue;

        // Parse "15:39" to minutes
        const [hours, minutes] = timeStr.split(':').map(Number);
        const prayerStart = hours * 60 + minutes;
        const prayerEnd = prayerStart + prayer.duration;

        if (currentTime >= prayerStart && currentTime < prayerEnd) {
            prayerNameEl.innerText = prayer.ar;
            prayerModal.style.display = 'flex';
            return true;
        }
    }

    prayerModal.style.display = 'none';
    return false;
}

// Check every minute
setInterval(() => {
    if (userCity) fetchPrayerTimes();
}, 60000);
