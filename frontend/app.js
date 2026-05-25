const API_BASE = '/api';
const USER_ID = document.getElementById('userIdInput').value;

let map;
let markers = {};
let stations = [];
let selectedStation = null;
let activeRental = null;

document.addEventListener('DOMContentLoaded', async () => {
    initMap();
    await loadStations();
    await checkActiveRental();
    setupEventListeners();
    setInterval(refreshData, 10000);
});

function initMap() {
    map = L.map('map').setView([39.9042, 116.4074], 15);
    
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);
}

async function loadStations() {
    try {
        const response = await fetch(`${API_BASE}/stations`);
        stations = await response.json();
        updateMapMarkers();
        updateStationsList();
    } catch (error) {
        showToast('加载伞桩数据失败', 'error');
        console.error(error);
    }
}

function updateMapMarkers() {
    Object.values(markers).forEach(marker => map.removeLayer(marker));
    markers = {};

    stations.forEach(station => {
        const color = getMarkerColor(station.available_umbrellas, station.capacity);
        const icon = createCustomIcon(color);
        
        const marker = L.marker([station.latitude, station.longitude], { icon })
            .addTo(map);
        
        const popupContent = createPopupContent(station);
        marker.bindPopup(popupContent, { className: 'custom-popup' });
        
        marker.on('click', () => selectStation(station));
        
        markers[station.id] = marker;
    });
}

function createCustomIcon(color) {
    return L.divIcon({
        className: 'custom-marker',
        html: `<div style="
            width: 40px;
            height: 40px;
            background: ${color};
            border-radius: 50% 50% 50% 0;
            transform: rotate(-45deg);
            display: flex;
            align-items: center;
            justify-content: center;
            box-shadow: 0 4px 10px rgba(0,0,0,0.3);
            border: 3px solid white;
        ">
            <span style="
                transform: rotate(45deg);
                color: white;
                font-weight: bold;
                font-size: 14px;
            ">☂</span>
        </div>`,
        iconSize: [40, 40],
        iconAnchor: [20, 40]
    });
}

function getMarkerColor(available, capacity) {
    const ratio = available / capacity;
    if (available === 0) return '#ef4444';
    if (ratio < 0.3) return '#f59e0b';
    return '#10b981';
}

function createPopupContent(station) {
    return `
        <div class="popup-name">${station.name}</div>
        <div class="popup-address">${station.address}</div>
        <div class="popup-stats">
            <div class="popup-stat">
                <div class="num">${station.available_umbrellas}</div>
                <div class="lbl">可用</div>
            </div>
            <div class="popup-stat">
                <div class="num">${station.capacity}</div>
                <div class="lbl">容量</div>
            </div>
        </div>
    `;
}

function updateStationsList() {
    const listEl = document.getElementById('stationsList');
    listEl.innerHTML = '';

    stations.forEach(station => {
        const item = document.createElement('div');
        item.className = `station-list-item ${selectedStation?.id === station.id ? 'selected' : ''}`;
        
        let countClass = 'available';
        if (station.available_umbrellas === 0) countClass = 'empty';
        else if (station.available_umbrellas / station.capacity < 0.3) countClass = 'low';
        
        item.innerHTML = `
            <div class="info">
                <div class="name">${station.name}</div>
                <div class="address">${station.address}</div>
            </div>
            <div class="count ${countClass}">${station.available_umbrellas}/${station.capacity}</div>
        `;
        
        item.addEventListener('click', () => {
            selectStation(station);
            map.setView([station.latitude, station.longitude], 16);
            markers[station.id].openPopup();
        });
        
        listEl.appendChild(item);
    });
}

function selectStation(station) {
    selectedStation = station;
    updateStationCard();
    updateStationsList();
    
    const borrowBtn = document.getElementById('borrowBtn');
    if (station.available_umbrellas > 0 && !activeRental) {
        borrowBtn.disabled = false;
    } else {
        borrowBtn.disabled = true;
    }
}

function updateStationCard() {
    const cardEl = document.getElementById('stationCard');
    
    if (!selectedStation) {
        cardEl.innerHTML = '<p class="hint">点击地图上的伞桩查看详情</p>';
        return;
    }
    
    cardEl.innerHTML = `
        <div class="name">${selectedStation.name}</div>
        <div class="address">📍 ${selectedStation.address}</div>
        <div class="stats">
            <div class="stat-item">
                <div class="number">${selectedStation.available_umbrellas}</div>
                <div class="label">可用雨伞</div>
            </div>
            <div class="stat-item">
                <div class="number">${selectedStation.capacity}</div>
                <div class="label">总容量</div>
            </div>
        </div>
    `;
}

async function checkActiveRental() {
    try {
        const response = await fetch(`${API_BASE}/rentals/active?user_id=${USER_ID}`);
        activeRental = await response.json();
        updateCurrentRentalUI();
    } catch (error) {
        console.error(error);
    }
}

function updateCurrentRentalUI() {
    const section = document.getElementById('currentRentalSection');
    const card = document.getElementById('currentRentalCard');
    const borrowBtn = document.getElementById('borrowBtn');
    
    if (activeRental) {
        section.style.display = 'block';
        
        const isOverdue = activeRental.overdue && activeRental.overdue.is_overdue;
        const overdueClass = isOverdue ? 'overdue' : '';
        
        card.className = `rental-card active ${overdueClass}`;
        
        let overdueHtml = '';
        if (isOverdue) {
            const overdueHours = activeRental.overdue.overdue_hours;
            const overdueDays = activeRental.overdue.days_overdue;
            let overdueText = '';
            if (overdueDays > 0) {
                overdueText = `已逾期 ${overdueDays} 天 ${overdueHours % 24} 小时`;
            } else {
                overdueText = `已逾期 ${overdueHours} 小时`;
            }
            overdueHtml = `<div class="overdue-badge">⚠️ ${overdueText}</div>`;
            
            showToast('您有一把雨伞已逾期，请尽快归还！', 'error');
        }
        
        card.innerHTML = `
            <p>雨伞ID: <strong>${activeRental.umbrella_id}</strong></p>
            <p>借出点: ${activeRental.station_from_name}</p>
            <p>借出时间: ${formatTime(activeRental.start_time)}</p>
            ${overdueHtml}
        `;
        borrowBtn.disabled = true;
    } else {
        section.style.display = 'none';
        if (selectedStation && selectedStation.available_umbrellas > 0) {
            borrowBtn.disabled = false;
        }
    }
}

function setupEventListeners() {
    document.getElementById('borrowBtn').addEventListener('click', openBorrowModal);
    document.getElementById('returnBtn').addEventListener('click', openReturnModal);
    document.getElementById('viewHistoryBtn').addEventListener('click', openHistoryModal);
    
    document.getElementById('closeQrModal').addEventListener('click', closeBorrowModal);
    document.getElementById('closeReturnModal').addEventListener('click', closeReturnModal);
    document.getElementById('closeHistoryModal').addEventListener('click', closeHistoryModal);
    
    document.getElementById('confirmBorrowBtn').addEventListener('click', confirmBorrow);
    document.getElementById('cancelBorrowBtn').addEventListener('click', closeBorrowModal);
    document.getElementById('cancelReturnBtn').addEventListener('click', closeReturnModal);
}

function openBorrowModal() {
    if (!selectedStation) {
        showToast('请先选择一个伞桩', 'error');
        return;
    }
    
    document.getElementById('qrStationName').textContent = selectedStation.name;
    document.getElementById('qrAvailable').textContent = selectedStation.available_umbrellas + ' 把';
    document.getElementById('qrModal').style.display = 'flex';
}

function closeBorrowModal() {
    document.getElementById('qrModal').style.display = 'none';
}

async function confirmBorrow() {
    if (!selectedStation) return;
    
    try {
        const response = await fetch(`${API_BASE}/rentals`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                station_id: selectedStation.id,
                user_id: USER_ID
            })
        });
        
        const result = await response.json();
        
        if (!response.ok) {
            throw new Error(result.error || '借伞失败');
        }
        
        showToast('借伞成功！请保管好雨伞', 'success');
        closeBorrowModal();
        await refreshData();
    } catch (error) {
        showToast(error.message, 'error');
    }
}

function openReturnModal() {
    const listEl = document.getElementById('returnStationsList');
    listEl.innerHTML = '';
    
    stations.forEach(station => {
        const availableSlots = station.capacity - station.available_umbrellas;
        const isFull = availableSlots <= 0;
        
        const item = document.createElement('div');
        item.className = `return-station-item ${isFull ? 'disabled' : ''}`;
        
        item.innerHTML = `
            <div class="info">
                <div class="name">${station.name}</div>
                <div class="address">${station.address}</div>
            </div>
            <div class="capacity">
                ${isFull ? '<span class="full-hint">已满</span>' : `空位: ${availableSlots}`}
            </div>
        `;
        
        if (!isFull) {
            item.addEventListener('click', () => confirmReturn(station.id));
        }
        
        listEl.appendChild(item);
    });
    
    document.getElementById('returnModal').style.display = 'flex';
}

function closeReturnModal() {
    document.getElementById('returnModal').style.display = 'none';
}

async function confirmReturn(stationId) {
    if (!activeRental) return;
    
    try {
        const response = await fetch(`${API_BASE}/rentals/${activeRental.id}/return`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ station_id: stationId })
        });
        
        const result = await response.json();
        
        if (!response.ok) {
            throw new Error(result.error || '归还失败');
        }
        
        showToast('归还成功！感谢您的使用', 'success');
        closeReturnModal();
        await refreshData();
    } catch (error) {
        showToast(error.message, 'error');
    }
}

async function openHistoryModal() {
    try {
        const response = await fetch(`${API_BASE}/rentals?user_id=${USER_ID}`);
        const rentals = await response.json();
        
        const listEl = document.getElementById('historyList');
        
        if (rentals.length === 0) {
            listEl.innerHTML = '<p class="hint">暂无借还记录</p>';
        } else {
            listEl.innerHTML = rentals.map(rental => {
                let statusHtml = '';
                if (rental.status === 'active') {
                    const isOverdue = rental.overdue && rental.overdue.is_overdue;
                    if (isOverdue) {
                        statusHtml = `<span class="status active">🔴 使用中 - ⚠️ 已逾期 ${rental.overdue.overdue_hours}小时</span>`;
                    } else {
                        statusHtml = `<span class="status active">🔴 使用中</span>`;
                    }
                } else {
                    statusHtml = `<span class="status completed">✅ 已归还 (${formatTime(rental.end_time)})</span>`;
                }
                
                return `
                <div class="history-item ${rental.status}">
                    <div class="date">${formatTime(rental.start_time)}</div>
                    <div class="umbrella">雨伞: ${rental.umbrella_id}</div>
                    <div class="route">
                        从: ${getStationName(rental.station_from)}
                        ${rental.station_to ? `→ 到: ${getStationName(rental.station_to)}` : ''}
                    </div>
                    <div class="status ${rental.status}">
                        ${rental.status === 'active' 
                            ? (rental.overdue?.is_overdue 
                                ? `🔴 使用中 - ⚠️ 已逾期 ${rental.overdue.overdue_hours}小时` 
                                : '🔴 使用中')
                            : `✅ 已归还 (${formatTime(rental.end_time)})`}
                    </div>
                </div>
            `;
            }).join('');
        }
        
        document.getElementById('historyModal').style.display = 'flex';
    } catch (error) {
        showToast('加载记录失败', 'error');
        console.error(error);
    }
}

function closeHistoryModal() {
    document.getElementById('historyModal').style.display = 'none';
}

function getStationName(stationId) {
    const station = stations.find(s => s.id === stationId);
    return station ? station.name : stationId;
}

function formatTime(timeStr) {
    if (!timeStr) return '';
    const date = new Date(timeStr);
    return date.toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
    });
}

async function refreshData() {
    await loadStations();
    await checkActiveRental();
    if (selectedStation) {
        const updated = stations.find(s => s.id === selectedStation.id);
        if (updated) {
            selectedStation = updated;
            updateStationCard();
        }
    }
}

function showToast(message, type = '') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type}`;
    toast.style.display = 'block';
    
    setTimeout(() => {
        toast.style.display = 'none';
    }, 3000);
}
