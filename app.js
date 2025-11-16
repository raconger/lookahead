// App State
const state = {
    map: null,
    currentPosition: null,
    heading: null,
    headingMethod: 'detecting',
    positionHistory: [],
    markers: {
        current: null,
        heading: null,
        pois: []
    },
    searchDistance: 3,
    activeCategories: new Set(['cafe', 'restaurant', 'fuel', 'toilets']),
    pois: []
};

// Initialize map
function initMap() {
    state.map = L.map('map').setView([37.7749, -122.4194], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19
    }).addTo(state.map);

    updateStatus('location', 'Waiting for permission...');
}

// Update status display
function updateStatus(type, message) {
    const statusElements = {
        location: 'location-status',
        heading: 'heading-status',
        method: 'method-status'
    };

    const element = document.getElementById(statusElements[type]);
    if (element) {
        element.textContent = message;
    }
}

// Geolocation tracking
function startLocationTracking() {
    if (!navigator.geolocation) {
        updateStatus('location', 'Geolocation not supported');
        return;
    }

    const options = {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 5000
    };

    navigator.geolocation.watchPosition(
        handlePositionUpdate,
        handlePositionError,
        options
    );
}

function handlePositionUpdate(position) {
    const { latitude, longitude, heading: gpsHeading } = position.coords;

    state.currentPosition = { latitude, longitude };

    // Store position history for movement-based heading
    state.positionHistory.push({
        lat: latitude,
        lon: longitude,
        timestamp: Date.now()
    });

    // Keep only last 10 positions
    if (state.positionHistory.length > 10) {
        state.positionHistory.shift();
    }

    // Update map
    updateMapPosition(latitude, longitude);
    updateStatus('location', `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`);

    // Try to get heading from GPS if available
    if (gpsHeading !== null && gpsHeading !== undefined) {
        state.heading = gpsHeading;
        state.headingMethod = 'GPS';
        updateHeadingDisplay(gpsHeading);
    } else {
        // Fall back to calculated heading from movement
        calculateHeadingFromMovement();
    }
}

function handlePositionError(error) {
    let message = 'Error getting location';
    switch(error.code) {
        case error.PERMISSION_DENIED:
            message = 'Permission denied';
            break;
        case error.POSITION_UNAVAILABLE:
            message = 'Position unavailable';
            break;
        case error.TIMEOUT:
            message = 'Request timeout';
            break;
    }
    updateStatus('location', message);
}

// Calculate heading from movement history
function calculateHeadingFromMovement() {
    if (state.positionHistory.length < 2) {
        updateStatus('heading', 'Need more data...');
        return;
    }

    // Get two points with enough distance and time between them
    const recent = state.positionHistory[state.positionHistory.length - 1];
    const older = state.positionHistory[Math.max(0, state.positionHistory.length - 3)];

    const timeDiff = recent.timestamp - older.timestamp;
    const distance = calculateDistance(older.lat, older.lon, recent.lat, recent.lon);

    // Only calculate if we've moved significantly (at least 10 meters)
    if (distance < 0.01) {
        updateStatus('heading', 'Waiting for movement...');
        updateStatus('method', 'Movement (stationary)');
        return;
    }

    const heading = calculateBearing(older.lat, older.lon, recent.lat, recent.lon);
    state.heading = heading;
    state.headingMethod = 'Movement';

    updateHeadingDisplay(heading);
}

// Calculate bearing between two points
function calculateBearing(lat1, lon1, lat2, lon2) {
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) -
              Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);

    let bearing = Math.atan2(y, x) * 180 / Math.PI;
    return (bearing + 360) % 360;
}

// Calculate distance in km
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Earth's radius in km
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    return R * c;
}

// Compass/orientation heading
function startCompassTracking() {
    if (window.DeviceOrientationEvent) {
        // Request permission on iOS 13+
        if (typeof DeviceOrientationEvent.requestPermission === 'function') {
            DeviceOrientationEvent.requestPermission()
                .then(permissionState => {
                    if (permissionState === 'granted') {
                        window.addEventListener('deviceorientationabsolute', handleOrientation, true);
                        window.addEventListener('deviceorientation', handleOrientation, true);
                    } else {
                        updateStatus('method', 'Compass permission denied');
                    }
                })
                .catch(console.error);
        } else {
            // Non-iOS 13+ devices
            window.addEventListener('deviceorientationabsolute', handleOrientation, true);
            window.addEventListener('deviceorientation', handleOrientation, true);
        }
    } else {
        updateStatus('method', 'Compass not available');
    }
}

function handleOrientation(event) {
    let heading = null;

    // Try to get absolute heading (compass heading)
    if (event.absolute && event.alpha !== null) {
        heading = 360 - event.alpha; // Convert to compass heading
    } else if (event.webkitCompassHeading !== undefined) {
        // iOS Safari
        heading = event.webkitCompassHeading;
    }

    if (heading !== null) {
        state.heading = heading;
        state.headingMethod = 'Compass';
        updateHeadingDisplay(heading);
    }
}

// Update heading display
function updateHeadingDisplay(heading) {
    const direction = getCardinalDirection(heading);
    updateStatus('heading', `${Math.round(heading)}° (${direction})`);
    updateStatus('method', state.headingMethod);

    // Update heading arrow on map
    if (state.currentPosition) {
        drawHeadingArrow(state.currentPosition.latitude, state.currentPosition.longitude, heading);
    }
}

// Get cardinal direction from degrees
function getCardinalDirection(degrees) {
    const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const index = Math.round(degrees / 45) % 8;
    return directions[index];
}

// Update map with current position
function updateMapPosition(lat, lon) {
    // Remove old marker
    if (state.markers.current) {
        state.map.removeLayer(state.markers.current);
    }

    // Add new marker
    state.markers.current = L.circleMarker([lat, lon], {
        color: '#3388ff',
        fillColor: '#3388ff',
        fillOpacity: 0.8,
        radius: 8
    }).addTo(state.map);

    // Center map on first position
    if (state.positionHistory.length === 1) {
        state.map.setView([lat, lon], 15);
    }
}

// Draw heading arrow on map
function drawHeadingArrow(lat, lon, heading) {
    // Remove old arrow
    if (state.markers.heading) {
        state.map.removeLayer(state.markers.heading);
    }

    // Calculate end point of arrow (500 meters ahead)
    const distance = 0.5; // km
    const endPoint = calculateDestinationPoint(lat, lon, heading, distance);

    // Draw arrow as polyline
    state.markers.heading = L.polyline(
        [[lat, lon], [endPoint.lat, endPoint.lon]],
        {
            color: '#ff6b6b',
            weight: 4,
            opacity: 0.8
        }
    ).addTo(state.map);

    // Add arrowhead
    const arrowHead = L.marker([endPoint.lat, endPoint.lon], {
        icon: L.divIcon({
            className: 'arrow-icon',
            html: `<div style="transform: rotate(${heading}deg); width: 0; height: 0; border-left: 8px solid transparent; border-right: 8px solid transparent; border-bottom: 16px solid #ff6b6b; margin-left: -8px; margin-top: -16px;"></div>`,
            iconSize: [16, 16]
        })
    }).addTo(state.map);

    // Store both for removal
    state.markers.heading = L.layerGroup([state.markers.heading, arrowHead]).addTo(state.map);
}

// Calculate destination point given start, bearing, and distance
function calculateDestinationPoint(lat, lon, bearing, distance) {
    const R = 6371; // Earth's radius in km
    const δ = distance / R;
    const θ = bearing * Math.PI / 180;

    const φ1 = lat * Math.PI / 180;
    const λ1 = lon * Math.PI / 180;

    const φ2 = Math.asin(
        Math.sin(φ1) * Math.cos(δ) +
        Math.cos(φ1) * Math.sin(δ) * Math.cos(θ)
    );

    const λ2 = λ1 + Math.atan2(
        Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
        Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2)
    );

    return {
        lat: φ2 * 180 / Math.PI,
        lon: λ2 * 180 / Math.PI
    };
}

// POI Search functionality
function setupPOIControls() {
    const distanceSlider = document.getElementById('distance-slider');
    const distanceValue = document.getElementById('distance-value');
    const searchBtn = document.getElementById('search-btn');
    const categoryButtons = document.querySelectorAll('.category-btn');
    const closeResults = document.getElementById('close-results');

    // Distance slider
    distanceSlider.addEventListener('input', (e) => {
        state.searchDistance = parseFloat(e.target.value);
        distanceValue.textContent = `${state.searchDistance} km`;
    });

    // Category toggles
    categoryButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const category = btn.dataset.category;
            if (state.activeCategories.has(category)) {
                state.activeCategories.delete(category);
                btn.classList.remove('active');
            } else {
                state.activeCategories.add(category);
                btn.classList.add('active');
            }
        });
    });

    // Search button
    searchBtn.addEventListener('click', () => {
        if (state.currentPosition && state.heading !== null) {
            searchPOIsAhead();
        }
    });

    // Close results
    closeResults.addEventListener('click', () => {
        document.getElementById('results-panel').classList.remove('visible');
    });

    // Enable search button when position and heading are available
    setInterval(() => {
        searchBtn.disabled = !(state.currentPosition && state.heading !== null);
    }, 500);
}

// Search for POIs ahead along heading
async function searchPOIsAhead() {
    if (!state.currentPosition || state.heading === null) return;

    const { latitude, longitude } = state.currentPosition;
    const heading = state.heading;
    const distance = state.searchDistance;

    // Calculate search corridor (cone ahead)
    const searchCone = calculateSearchCone(latitude, longitude, heading, distance);

    // Build Overpass query
    const query = buildOverpassQuery(searchCone);

    try {
        document.getElementById('search-btn').textContent = 'Searching...';

        const response = await fetch('https://overpass-api.de/api/interpreter', {
            method: 'POST',
            body: query
        });

        const data = await response.json();

        // Filter POIs within heading cone
        const filteredPOIs = filterPOIsInCone(data.elements, latitude, longitude, heading, distance);

        // Display results
        displayPOIs(filteredPOIs);

        document.getElementById('search-btn').textContent = 'Search Ahead';
    } catch (error) {
        console.error('Error searching POIs:', error);
        alert('Error searching for places. Please try again.');
        document.getElementById('search-btn').textContent = 'Search Ahead';
    }
}

// Calculate search cone bounds
function calculateSearchCone(lat, lon, heading, distance) {
    const coneAngle = 60; // ±30° from heading

    // Calculate bounding box that encompasses the cone
    // Use slightly larger radius to ensure we get all POIs
    const searchRadius = distance * 1.2;

    const latDelta = (searchRadius / 6371) * (180 / Math.PI);
    const lonDelta = (searchRadius / 6371) * (180 / Math.PI) / Math.cos(lat * Math.PI / 180);

    return {
        minLat: lat - latDelta,
        maxLat: lat + latDelta,
        minLon: lon - lonDelta,
        maxLon: lon + lonDelta,
        centerLat: lat,
        centerLon: lon,
        heading: heading,
        distance: distance,
        coneAngle: coneAngle
    };
}

// Build Overpass API query
function buildOverpassQuery(cone) {
    const categories = Array.from(state.activeCategories);

    // Map categories to Overpass tags
    const tagMap = {
        'cafe': 'amenity=cafe',
        'restaurant': 'amenity=restaurant',
        'fuel': 'amenity=fuel',
        'toilets': 'amenity=toilets'
    };

    const filters = categories.map(cat => tagMap[cat]).join('');

    return `[out:json][timeout:25];
(
  ${categories.map(cat => `node["amenity"="${cat === 'cafe' ? 'cafe' : cat === 'restaurant' ? 'restaurant' : cat === 'fuel' ? 'fuel' : 'toilets'}"](${cone.minLat},${cone.minLon},${cone.maxLat},${cone.maxLon});`).join('\n  ')}
);
out body;`;
}

// Filter POIs within the heading cone
function filterPOIsInCone(elements, centerLat, centerLon, heading, maxDistance) {
    const coneAngle = 30; // degrees on each side

    return elements.map(el => {
        const dist = calculateDistance(centerLat, centerLon, el.lat, el.lon);
        const bearing = calculateBearing(centerLat, centerLon, el.lat, el.lon);

        // Calculate angular difference
        let angleDiff = Math.abs(bearing - heading);
        if (angleDiff > 180) angleDiff = 360 - angleDiff;

        return {
            ...el,
            distance: dist,
            bearing: bearing,
            angleDiff: angleDiff,
            inCone: angleDiff <= coneAngle && dist <= maxDistance && dist > 0.05 // exclude very close ones
        };
    })
    .filter(poi => poi.inCone)
    .sort((a, b) => a.distance - b.distance);
}

// Display POIs on map and in list
function displayPOIs(pois) {
    state.pois = pois;

    // Clear existing POI markers
    state.markers.pois.forEach(marker => state.map.removeLayer(marker));
    state.markers.pois = [];

    // Add new markers
    const icons = {
        cafe: '☕',
        restaurant: '🍴',
        fuel: '⛽',
        toilets: '🚻'
    };

    pois.forEach((poi, index) => {
        const icon = icons[poi.tags?.amenity] || '📍';

        const marker = L.marker([poi.lat, poi.lon], {
            icon: L.divIcon({
                className: 'poi-marker',
                html: `<div style="font-size: 24px;">${icon}</div>`,
                iconSize: [30, 30]
            })
        }).addTo(state.map);

        marker.bindPopup(`
            <strong>${poi.tags?.name || 'Unnamed'}</strong><br>
            ${poi.tags?.amenity}<br>
            ${poi.distance.toFixed(2)} km ahead
        `);

        state.markers.pois.push(marker);
    });

    // Show results panel
    displayResultsList(pois);
    document.getElementById('results-panel').classList.add('visible');
}

// Display results in list
function displayResultsList(pois) {
    const resultsList = document.getElementById('results-list');

    if (pois.length === 0) {
        resultsList.innerHTML = '<div style="padding: 16px; text-align: center; color: #999;">No places found ahead</div>';
        return;
    }

    const icons = {
        cafe: '☕',
        restaurant: '🍴',
        fuel: '⛽',
        toilets: '🚻'
    };

    resultsList.innerHTML = pois.map((poi, index) => {
        const icon = icons[poi.tags?.amenity] || '📍';
        const name = poi.tags?.name || 'Unnamed';
        const type = poi.tags?.amenity || 'unknown';
        const distance = poi.distance < 1
            ? `${(poi.distance * 1000).toFixed(0)} m`
            : `${poi.distance.toFixed(1)} km`;

        return `
            <div class="poi-item" onclick="focusPOI(${index})">
                <div class="poi-item-header">
                    <div class="poi-name">
                        <span class="poi-icon">${icon}</span>
                        ${name}
                    </div>
                    <div class="poi-distance">${distance}</div>
                </div>
                <div class="poi-type">${type}</div>
            </div>
        `;
    }).join('');
}

// Focus on a POI when clicked
window.focusPOI = function(index) {
    const poi = state.pois[index];
    if (poi) {
        state.map.setView([poi.lat, poi.lon], 16);
        state.markers.pois[index].openPopup();
    }
};

// Initialize app
function init() {
    initMap();
    startLocationTracking();
    startCompassTracking();
    setupPOIControls();
}

// Start when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
