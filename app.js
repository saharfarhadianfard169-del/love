const api = {
  async get(url) { const r = await fetch(url); return r.json(); },
  async post(url, data) {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data || {}) });
    return r.json();
  }
};

const $ = (id) => document.getElementById(id);
const authScreen = $('authScreen');
const mainScreen = $('mainScreen');

let map = null, myMarker = null, partnerMarker = null, lineBetween = null;
let watchId = null, pollLocInterval = null;
let currentUserName = '';
let hasCentered = false;
let myBatteryLevel = 100;

// ============================================================
// متغیرهای محاسبه سرعت
// ============================================================
let lastLat = null;
let lastLng = null;
let lastTime = null;
let lastGpsSpeed = 0; // ذخیره آخرین سرعت معتبر

// ============================================================
// باتری
// ============================================================
if (navigator.getBattery) {
  navigator.getBattery().then(battery => {
    myBatteryLevel = Math.round(battery.level * 100);
    $('myBattery').textContent = myBatteryLevel + '%';
    battery.addEventListener('levelchange', () => {
      myBatteryLevel = Math.round(battery.level * 100);
      $('myBattery').textContent = myBatteryLevel + '%';
    });
  });
} else {
  $('myBattery').textContent = 'نامشخص';
}

// ============================================================
// ورود
// ============================================================
$('enterBtn').onclick = async () => {
  const name = $('nameInput').value.trim();
  const err = $('nameError');
  err.textContent = '';
  $('enterBtn').disabled = true;

  if (name.length < 2) {
    err.textContent = 'اسم باید حداقل ۲ حرف باشد';
    $('enterBtn').disabled = false;
    return;
  }

  try {
    const result = await api.post('/api/enter', { name });
    if (result.error) {
      err.textContent = result.error;
      $('enterBtn').disabled = false;
      return;
    }
    openMain(result.name);
  } catch (e) {
    err.textContent = 'خطا در اتصال به سرور';
    $('enterBtn').disabled = false;
  }
};

$('nameInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('enterBtn').click(); });

async function openMain(name) {
  currentUserName = name;
  authScreen.classList.remove('active');
  mainScreen.classList.add('active');
  $('myName').textContent = name;
  $('meChip').textContent = name;

  initMap();
  
  setTimeout(() => {
    if(map) map.invalidateSize();
    startLocationTracking();
    pollLocInterval = setInterval(fetchPartnerAndUpdate, 3000);
  }, 200);
}

function initMap() {
  map = L.map('map', { zoomControl: false }).setView([29.5918, 52.5837], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
}

// ============================================================
// لوکیشن و سرعت (ترکیب GPS و محاسبه دستی)
// ============================================================
function startLocationTracking() {
  if (!navigator.geolocation) return;

  watchId = navigator.geolocation.watchPosition(
    async (pos) => {
      const { latitude, longitude, speed } = pos.coords;
      const now = Date.now();
      
      let finalSpeedKmh = 0;

      // ۱. اولویت با سرعت واقعی GPS (مخصوص گوشی)
      if (speed !== null && speed !== undefined && !isNaN(speed)) {
        finalSpeedKmh = speed * 3.6;
        lastGpsSpeed = finalSpeedKmh;
      } 
      // ۲. اگر GPS سرعت نداد، خودمون از فاصله/زمان حساب می‌کنیم (مخصوص لپ‌تاپ)
      else if (lastLat !== null && lastLng !== null && lastTime !== null) {
        const distMeters = haversine(lastLat, lastLng, latitude, longitude) * 1000;
        const timeDiffSecs = (now - lastTime) / 1000;
        
        // اگر بیش از ۱ متر جابه‌جا شده باشه
        if (distMeters > 1 && timeDiffSecs > 0) {
          finalSpeedKmh = (distMeters / timeDiffSecs) * 3.6;
          lastGpsSpeed = finalSpeedKmh;
        } else {
          finalSpeedKmh = 0;
        }
      }

      lastLat = latitude;
      lastLng = longitude;
      lastTime = now;

      // نمایش سرعت
      $('mySpeed').textContent = Math.round(finalSpeedKmh) + ' km/h';

      // ارسال به سرور
      await api.post('/api/location', { 
        lat: latitude, 
        lng: longitude, 
        speed: finalSpeedKmh,
        battery: myBatteryLevel
      });

      updateMyMarker(latitude, longitude);
      await fetchPartnerAndUpdate();
    },
    (err) => console.warn('خطای لوکیشن:', err.message),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
  );
}

function updateMyMarker(lat, lng) {
  if (!map) return;
  if (!myMarker) {
    myMarker = L.circleMarker([lat, lng], { radius: 8, color: '#ffffff', fillColor: '#d0d0d0', fillOpacity: 1, weight: 2 }).addTo(map).bindPopup(`📍 ${currentUserName} (من)`);
    if (!hasCentered) { map.setView([lat, lng], 15); hasCentered = true; }
  } else {
    myMarker.setLatLng([lat, lng]);
  }
}

// ============================================================
// فاصله
// ============================================================
function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function formatDistance(km) {
  if (km < 1) return Math.round(km * 1000) + ' متر';
  if (km < 100) return km.toFixed(1) + ' کیلومتر';
  return Math.round(km) + ' کیلومتر';
}

async function fetchPartnerAndUpdate() {
  const data = await api.get('/api/couple-location');
  if (!data || data.error || !map) return;

  const myLoc = data.me;
  const partners = data.others || [];

  if (myLoc.speed !== null && myLoc.speed !== undefined) $('mySpeed').textContent = Math.round(myLoc.speed) + ' km/h';
  if (myLoc.battery !== null) $('myBattery').textContent = myLoc.battery + '%';

  if (partners.length === 0) {
    $('partnerChip').textContent = 'هنوز کسی نیومده';
    $('partnerNameDisplay').textContent = 'شریک';
    $('partnerSpeed').textContent = '—';
    $('partnerBattery').textContent = '—';
    $('distanceValue').textContent = '—';
    if (partnerMarker) { map.removeLayer(partnerMarker); partnerMarker = null; }
    if (lineBetween) { map.removeLayer(lineBetween); lineBetween = null; }
    return;
  }
  
  const p = partners[0];
  $('partnerChip').textContent = p.name;
  $('partnerNameDisplay').textContent = p.name;
  $('partnerSpeed').textContent = Math.round(p.speed || 0) + ' km/h';
  $('partnerBattery').textContent = (p.battery || 100) + '%';

  if (!p.updated_at) return;

  if (partnerMarker) { map.removeLayer(partnerMarker); partnerMarker = null; }
  if (lineBetween) { map.removeLayer(lineBetween); lineBetween = null; }

  if (p.lat && p.lng) {
    partnerMarker = L.circleMarker([p.lat, p.lng], { radius: 8, color: '#cfae8e', fillColor: '#cfae8e', fillOpacity: 0.9, weight: 2 }).addTo(map).bindPopup(`📍 ${p.name}`);

    if (myLoc.lat && myLoc.lng) {
      const km = haversine(myLoc.lat, myLoc.lng, p.lat, p.lng);
      $('distanceValue').textContent = formatDistance(km);
      lineBetween = L.polyline([[myLoc.lat, myLoc.lng], [p.lat, p.lng]], { color: '#cfae8e', weight: 2, dashArray: '5,5' }).addTo(map);
      
      const bounds = L.latLngBounds([myLoc.lat, myLoc.lng], [p.lat, p.lng]);
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 15 });
    } else {
      $('distanceValue').textContent = 'در انتظار لوکیشن شما...';
      map.setView([p.lat, p.lng], 14);
    }
  }
}

$('shareLocBtn').onclick = () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const { latitude, longitude } = pos.coords;
      await api.post('/api/location', { lat: latitude, lng: longitude, speed: 0, battery: myBatteryLevel });
      updateMyMarker(latitude, longitude);
      await fetchPartnerAndUpdate();
    },
    null, { enableHighAccuracy: true }
  );
};

$('logoutBtn').onclick = async () => {
  await api.post('/api/logout');
  if (watchId) navigator.geolocation.clearWatch(watchId);
  if (pollLocInterval) clearInterval(pollLocInterval);
  location.reload();
};

(async function init() {
  try {
    const me = await api.get('/api/me');
    if (me.authenticated) openMain(me.name);
  } catch (e) { console.warn(e); }
})();