/**
 * MedCensus Client Application
 * Handles local calculations, server synchronization, and premium UI rendering.
 */

// Application State
let state = {
    census: 103,
    providers: 6,
    mode: 'automatic', // 'automatic', 'normal', 'inadequate'
    sheetData: null,
    connectionStatus: 'offline'
};

// UI Elements
const els = {
    censusInput: document.getElementById('census-input'),
    censusSlider: document.getElementById('census-slider'),
    providersCountDisplay: document.getElementById('providers-count-display'),
    providerSelector: document.getElementById('provider-selector'),
    strategyAuto: document.getElementById('strategy-auto'),
    strategyNormal: document.getElementById('strategy-normal'),
    strategyInadequate: document.getElementById('strategy-inadequate'),
    modeStatusCard: document.getElementById('mode-status-card'),
    modeStatusTitle: document.getElementById('mode-status-title'),
    modeStatusDesc: document.getElementById('mode-status-desc'),
    modeIcon: document.getElementById('mode-icon'),
    sourceBadge: document.getElementById('source-badge'),
    providersGrid: document.getElementById('providers-grid'),
    metricTotalAssigned: document.getElementById('metric-total-assigned'),
    metricCensusDiff: document.getElementById('metric-census-diff'),
    metricAvgLoad: document.getElementById('metric-avg-load'),
    metricExtraPay: document.getElementById('metric-extra-pay'),
    metricCapLimit: document.getElementById('metric-cap-limit'),
    statusDot: document.getElementById('status-dot'),
    statusText: document.getElementById('status-text')
};

// Initialize Application
window.addEventListener('DOMContentLoaded', async () => {
    setupEventListeners();
    await fetchSheetData();
    calculateAndRender();
});

// Fetch Spreadsheet Data from API
async function fetchSheetData() {
    updateStatus('connecting', 'Connecting to server...');
    try {
        const response = await fetch('/api/data');
        if (!response.ok) throw new Error('API request failed');
        
        const data = await response.json();
        if (data && !data.error) {
            state.sheetData = data;
            state.connectionStatus = 'online';
            updateStatus('online', 'Connected to server (Cutoffs.ods synced)');
            console.log('Successfully synced ODS Cutoffs:', data);
        } else {
            throw new Error(data ? data.error : 'Invalid response format');
        }
    } catch (err) {
        state.connectionStatus = 'offline';
        updateStatus('offline', 'Local engine active (disconnected from server)');
        console.warn('Backend server not responding or spreadsheet failed to parse. Falling back to local JS calculation engine.', err);
    }
}

function updateStatus(status, text) {
    els.statusText.textContent = text;
    els.statusDot.className = 'status-dot';
    
    if (status === 'online') {
        els.statusDot.classList.add('green');
    } else if (status === 'connecting') {
        els.statusDot.classList.add('orange');
    } else {
        els.statusDot.classList.add('orange');
    }
}

// Math Engines
function getNormalAssignment(census, nProviders) {
    const q = Math.floor(census / nProviders);
    const r = census % nProviders;
    
    const assignment = {};
    for (let idx = 0; idx < nProviders; idx++) {
        const p = String.fromCharCode(65 + idx); // 'A', 'B', etc.
        assignment[p] = idx < r ? q + 1 : q;
    }
    return assignment;
}

function getInadequateAssignment(census, nProviders) {
    // If census <= 17 * N, normal assignment applies
    if (census <= 17 * nProviders) {
        return getNormalAssignment(census, nProviders);
    }
    
    // Find smallest k >= 1 such that (census - 25*k) / (n_providers - k) <= 18
    let selectedK = null;
    for (let k = 1; k < nProviders; k++) {
        const remainingCensus = census - 25 * k;
        const remainingProviders = nProviders - k;
        if (remainingCensus >= 0) {
            const avgRemaining = remainingCensus / remainingProviders;
            if (avgRemaining <= 18.0) {
                selectedK = k;
                break;
            }
        }
    }
    
    if (selectedK === null) {
        selectedK = nProviders - 1; // Fallback: all except one get 25
    }
    
    const assignment = {};
    // First k get 25
    for (let idx = 0; idx < selectedK; idx++) {
        const p = String.fromCharCode(65 + idx);
        assignment[p] = 25;
    }
    
    // The rest share the remainder
    const remainingCensus = census - 25 * selectedK;
    const remainingProviders = nProviders - selectedK;
    const q = Math.floor(remainingCensus / remainingProviders);
    const r = remainingCensus % remainingProviders;
    
    for (let idx = 0; idx < remainingProviders; idx++) {
        const p = String.fromCharCode(65 + selectedK + idx);
        assignment[p] = idx < r ? q + 1 : q;
    }
    
    return assignment;
}

// Core Calculator
function calculateAssignments(census, providers, mode) {
    let resolvedMode = mode;
    let source = 'computed';
    let sheetName = 'Computed Allocation';
    let assignment = null;

    // Determine resolved mode if set to automatic
    if (mode === 'automatic') {
        // Enforce normal staffing if the average workload does not exceed capacity
        let isNormal = false;
        if (providers === 5 && census <= 85) {
            isNormal = true;
        } else if (providers === 6 && census <= 104) {
            isNormal = true;
        } else if (providers === 7 && census <= 125) {
            isNormal = true;
        } else if (providers === 8 && census <= 140) {
            isNormal = true;
        }
        
        resolvedMode = isNormal ? 'normal' : 'inadequate';
    }

    // Step 1: Look up in spreadsheet data if available
    if (state.sheetData) {
        const censusKey = String(census);
        
        if (resolvedMode === 'normal' && state.sheetData.sheet2) {
            const sheetRow = state.sheetData.sheet2[censusKey];
            if (sheetRow) {
                const activeCount = Object.values(sheetRow).filter(v => v !== null && v !== '').length;
                if (activeCount === providers) {
                    assignment = { ...sheetRow };
                    source = 'sheet';
                    sheetName = 'Sheet2 (6-8 Providers)';
                }
            }
        } else if (resolvedMode === 'inadequate' && state.sheetData.sheet1 && providers === 6) {
            const sheetRow = state.sheetData.sheet1[censusKey];
            if (sheetRow) {
                assignment = { ...sheetRow };
                source = 'sheet';
                sheetName = 'Sheet1 (Inadequate Providers)';
            }
        }
    }

    // Step 2: Fall back to math engine if not found in sheets
    if (!assignment) {
        if (resolvedMode === 'normal') {
            assignment = getNormalAssignment(census, providers);
            sheetName = 'Computed (Normal)';
        } else {
            assignment = getInadequateAssignment(census, providers);
            sheetName = 'Computed (Inadequate/Surge Staffing)';
        }
    }

    // Format output for A-H
    const finalAssignment = {};
    const details = [];
    let assignedSum = 0;
    let extraPayCount = 0;

    for (let idx = 0; idx < 8; idx++) {
        const p = String.fromCharCode(65 + idx);
        const isActive = idx < providers;
        
        if (isActive) {
            let val = assignment[p];
            if (val === undefined || val === '' || val === null) {
                val = 0;
            } else {
                val = parseInt(val, 10);
            }
            
            finalAssignment[p] = val;
            assignedSum += val;
            
            const hasExtraPay = val >= 25 && resolvedMode === 'inadequate';
            if (hasExtraPay) extraPayCount++;
            
            details.push({
                id: p,
                patients: val,
                active: true,
                extraPay: hasExtraPay
            });
        } else {
            finalAssignment[p] = null;
            details.push({
                id: p,
                patients: 0,
                active: false,
                extraPay: false
            });
        }
    }

    return {
        census,
        providers,
        mode: resolvedMode,
        source,
        sheetName,
        assignment: finalAssignment,
        details,
        summary: {
            totalCensus: census,
            totalAssigned: assignedSum,
            extraPayCount,
            hasDiscrepancy: assignedSum !== census
        }
    };
}

// UI Rendering
function calculateAndRender() {
    const result = calculateAssignments(state.census, state.providers, state.mode);
    
    // Update Source Badge
    if (result.source === 'sheet') {
        els.sourceBadge.textContent = `📋 Local Sheet: ${result.sheetName}`;
        els.sourceBadge.style.background = 'hsla(150, 75%, 45%, 0.15)';
        els.sourceBadge.style.borderColor = 'hsla(150, 75%, 45%, 0.4)';
        els.sourceBadge.style.color = 'hsl(150, 80%, 75%)';
    } else {
        els.sourceBadge.textContent = `⚙️ ${result.sheetName}`;
        els.sourceBadge.style.background = 'hsla(230, 80%, 65%, 0.15)';
        els.sourceBadge.style.borderColor = 'hsla(230, 80%, 65%, 0.4)';
        els.sourceBadge.style.color = 'hsl(230, 85%, 75%)';
    }

    // Update Mode Status Alert Card
    els.modeStatusCard.className = 'mode-status-alert';
    if (result.mode === 'normal') {
        els.modeStatusCard.classList.add('alert-normal');
        els.modeStatusTitle.textContent = 'Adequate Providers Mode';
        els.modeIcon.textContent = '🛡️';
        els.metricCapLimit.textContent = '18';
        
        document.getElementById('mode-status-desc').textContent = `Optimal staffing level. Patients are distributed as evenly as possible. Workload is within normal limits (maximum workload <= 18 patients).`;
    } else {
        els.modeStatusCard.classList.add('alert-inadequate');
        els.modeStatusTitle.textContent = 'Inadequate Staffing Mode';
        els.modeIcon.textContent = '⚠️';
        els.metricCapLimit.textContent = '25+';
        
        document.getElementById('mode-status-desc').textContent = `Provider shortage detected. Surge staffing triggered. ${result.summary.extraPayCount} provider(s) assigned ${result.summary.extraPayCount > 1 ? 'loads' : 'a load'} of 25 patients for surge coverage.`;
    }

    // Render Provider Grid
    els.providersGrid.innerHTML = '';
    
    result.details.forEach(p => {
        const card = document.createElement('article');
        card.className = `provider-card ${p.active ? 'active' : 'inactive'}`;
        
        let loadClass = 'load-normal';
        let loadText = 'Standard Workload';
        
        if (p.active) {
            if (p.extraPay) {
                loadClass = 'load-extra-pay';
                loadText = 'Surge Staffing';
            } else if (p.patients >= 18) {
                // UI warning highlight triggers only at 18+ patients
                loadClass = 'load-warning';
                loadText = 'High Workload';
            }
            card.classList.add(loadClass);
        }
        
        // Progress percentage relative to 25 patients
        const pct = p.active ? Math.min(100, (p.patients / 25) * 100) : 0;
        
        card.innerHTML = `
            <div class="card-header-row">
                <span class="provider-name">Provider ${p.id}</span>
                <span class="load-badge">${p.active ? loadText : 'Off Duty'}</span>
            </div>
            <div class="patients-count-container">
                <span class="patients-count">${p.active ? p.patients : 0}</span>
                <span class="patients-unit">Patients</span>
            </div>
            <div class="card-progress-bar">
                <div class="card-progress-fill" style="width: ${pct}%"></div>
            </div>
        `;
        
        els.providersGrid.appendChild(card);
    });

    // Update Analytics Section
    els.metricTotalAssigned.textContent = result.summary.totalAssigned;
    els.metricAvgLoad.textContent = state.providers > 0 
        ? (result.summary.totalAssigned / state.providers).toFixed(1) 
        : '0';
        
    els.metricExtraPay.textContent = result.summary.extraPayCount;
    
    // Check discrepancy
    const diff = result.summary.totalAssigned - result.census;
    if (diff === 0) {
        els.metricCensusDiff.textContent = '✓ Fully Allocated';
        els.metricCensusDiff.className = 'metric-sub success-check';
    } else {
        els.metricCensusDiff.textContent = `${diff > 0 ? '+' : ''}${diff} patients discrepancy`;
        els.metricCensusDiff.className = 'metric-sub mismatch-alert';
    }
}

// Event Listeners Setup
function setupEventListeners() {
    // Synchronize Census range slider & numeric inputs
    els.censusInput.addEventListener('input', (e) => {
        let val = parseInt(e.target.value, 10);
        if (isNaN(val)) return; // Allow empty/partial inputs while typing
        
        // Only update UI states if the value is within bounds
        if (val >= 100 && val <= 150) {
            state.census = val;
            els.censusSlider.value = val;
            calculateAndRender();
        }
    });

    els.censusInput.addEventListener('change', (e) => {
        let val = parseInt(e.target.value, 10);
        // Correct/clamp boundaries once they finish typing (blur/enter)
        if (isNaN(val) || val < 100) val = 100;
        if (val > 150) val = 150;
        
        state.census = val;
        els.censusInput.value = val;
        els.censusSlider.value = val;
        calculateAndRender();
    });

    els.censusSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        state.census = val;
        els.censusInput.value = val;
        calculateAndRender();
    });

    // Preset buttons clicks
    document.querySelectorAll('.preset-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const val = parseInt(btn.dataset.value, 10);
            state.census = val;
            els.censusInput.value = val;
            els.censusSlider.value = Math.min(150, Math.max(100, val));
            calculateAndRender();
        });
    });

    // Active Provider buttons click
    document.querySelectorAll('.prov-select-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.prov-select-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const count = parseInt(btn.dataset.count, 10);
            state.providers = count;
            
            // Update labels
            const endLetter = String.fromCharCode(65 + count - 1);
            els.providersCountDisplay.textContent = `${count} Provider${count > 1 ? 's' : ''} (A - ${endLetter})`;
            
            calculateAndRender();
        });
    });

    // Strategy toggles click
    const strategies = [els.strategyAuto, els.strategyNormal, els.strategyInadequate];
    strategies.forEach(btn => {
        btn.addEventListener('click', () => {
            strategies.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            state.mode = btn.dataset.mode;
            calculateAndRender();
        });
    });
}
