/* This key is public. The shared draw can be read and edited without signing in. */
const prizeDrawSync = (() => {
    const url = 'https://uawjpdaaxewssdtfnadj.supabase.co';
    const key = 'sb_publishable_ChZAfDbXzfEy75ABFVn1iA_dHfkArP8';
    let app, client, version = null, baseline = null, busy = false;
    let polling = false, syncState = 'Connecting';
    const $ = id => document.getElementById(id);
    const copy = value => JSON.parse(JSON.stringify(value));
    const message = (id, text) => { $(id).textContent = text; };
    const emptyState = () => ({ participants: [], prizes: [], drawnPrizes: [], currentDrawIndex: 0 });

    function validate(state) {
        if (!state || !Array.isArray(state.participants) || !Array.isArray(state.prizes) ||
            !Array.isArray(state.drawnPrizes) || !Number.isSafeInteger(state.currentDrawIndex) ||
            state.currentDrawIndex < 0 || state.currentDrawIndex > state.prizes.length ||
            state.drawnPrizes.length > state.prizes.length ||
            !state.participants.every(p => p && typeof p.name === 'string' && typeof p.company === 'string') ||
            !state.prizes.every(p => p && typeof p.name === 'string' &&
                (p.restriction == null || typeof p.restriction === 'string' ||
                 (Array.isArray(p.restriction) && p.restriction.every(v => typeof v === 'string')))) ||
            !state.drawnPrizes.every(d => d === null || (d && d.winner &&
                typeof d.winner.name === 'string' && typeof d.winner.company === 'string' &&
                d.prize && typeof d.prize.name === 'string'))) {
            throw new Error('The saved draw has an invalid format. No data was changed.');
        }
        return state;
    }

    function current() {
        return copy({ participants: app.participants, prizes: app.prizes,
            drawnPrizes: app.drawnPrizes, currentDrawIndex: app.currentDrawIndex });
    }

    function dirty() {
        return baseline !== null && (app.editingParticipant !== null || app.editingPrize !== null ||
            JSON.stringify(current()) !== JSON.stringify(baseline));
    }

    function showSyncState(state) {
        syncState = state;
        const label = state === 'Synced' && dirty() ? 'Unsaved changes' : state;
        $('syncRefresh').textContent = 'Sync: ' + label;
    }

    function apply(row) {
        if (!row || !Number.isSafeInteger(Number(row.version)) || Number(row.version) < 1) {
            throw new Error('The server returned an invalid draw version.');
        }
        const state = copy(validate(row.state));
        version = Number(row.version);
        baseline = copy(state);
        app.participants = state.participants;
        app.prizes = state.prizes;
        app.drawnPrizes = state.drawnPrizes;
        app.currentDrawIndex = state.currentDrawIndex;
        app.isRedrawing = false;
        app.editingParticipant = null;
        app.editingPrize = null;
        app.updateParticipantsList();
        app.updatePrizesList();
        app.updateNewPrizeEligibility();
        app.updateUI();
    }

    async function rpc(name, args) {
        const result = await client.rpc(name, args);
        if (result.error) throw new Error(result.error.message);
        if (!Array.isArray(result.data) || result.data.length > 1) {
            throw new Error('The server returned an unexpected response.');
        }
        return result.data[0] || null;
    }

    function setBusy(value) {
        busy = value;
        if (value) showSyncState('Syncing');
        document.querySelectorAll('#settings input, #settings select, #settings button, #syncRefresh, #syncRetry, #syncMigrate, #syncEmpty').forEach(el => {
            if (value) {
                el.dataset.syncDisabled = el.disabled ? '1' : '0';
                el.disabled = true;
            } else if (el.dataset.syncDisabled !== undefined) {
                el.disabled = el.dataset.syncDisabled === '1';
                delete el.dataset.syncDisabled;
            }
        });
        if (!value) {
            app.updateDrawInfo();
            if (version === null) $('settingsToggle').disabled = true;
        }
    }

    async function save(state) {
        validate(state);
        const row = await rpc('public_prize_draw_save', { p_expected_version: version, p_state: state });
        if (!row) throw new Error('The server did not confirm the save.');
        apply(row);
        showSyncState('Synced');
    }

    function errorText(error) {
        return (error && error.message) || 'Unknown connection error';
    }

    async function openShared() {
        const row = await rpc('public_prize_draw_read');
        if (row) {
            apply(row);
            $('syncGate').hidden = true;
            showSyncState('Synced');
        } else {
            $('syncGate').hidden = false;
            $('syncInitialize').hidden = false;
            message('syncGateStatus', '');
            showSyncState('Setup required');
        }
    }

    async function initialize(state) {
        if (busy) return;
        setBusy(true);
        try {
            const row = await rpc('public_prize_draw_initialize', { p_state: validate(state) });
            if (!row) throw new Error('The server did not confirm initialization.');
            apply(row);
            $('syncGate').hidden = true;
            showSyncState('Synced');
        } catch (error) {
            showSyncState('Failed');
            message('syncGateStatus', 'Could not initialize: ' + errorText(error) +
                ' If someone else initialized the draw, use Retry connection to inspect it.');
            $('syncRetry').hidden = false;
        } finally {
            setBusy(false);
        }
    }

    async function refresh() {
        if (busy || app.isDrawing) return;
        if (dirty() && !confirm('Discard the unsaved changes currently on this page and load the shared draw? The saved browser settings will not be deleted.')) return;
        setBusy(true);
        try {
            const row = await rpc('public_prize_draw_read');
            if (!row) throw new Error('The shared draw no longer exists.');
            apply(row);
            $('syncGate').hidden = true;
            $('syncRetry').hidden = true;
            showSyncState('Synced');
        } catch (error) {
            showSyncState('Failed');
            message('syncGateStatus', 'Refresh failed: ' + errorText(error));
            $('syncGate').hidden = false;
            $('syncRetry').hidden = false;
        } finally {
            setBusy(false);
        }
    }

    async function poll() {
        if (!client || version === null || busy || polling || app.isDrawing ||
            $('settings').classList.contains('active') || dirty() || !$('syncGate').hidden) return;
        polling = true;
        try {
            const row = await rpc('public_prize_draw_read');
            if (!row) throw new Error('The shared draw no longer exists.');
            if (version !== null && $('syncGate').hidden &&
                !busy && !app.isDrawing && !$('settings').classList.contains('active') && !dirty() &&
                Number(row.version) > version) {
                apply(row);
            }
            if (!busy && !app.isDrawing && !$('settings').classList.contains('active') && !dirty()) {
                showSyncState('Synced');
            }
        } catch (error) {
            showSyncState('Failed');
            message('syncGateStatus', 'Sync failed: ' + errorText(error));
            $('syncGate').hidden = false;
            $('syncRetry').hidden = false;
        } finally {
            polling = false;
        }
    }

    function install(target) {
        app = target;
        const originalStart = app.startDraw.bind(app);
        app.startDraw = function () {
            if (busy || version === null) return;
            originalStart();
        };
        const originalRedraw = app.redraw.bind(app);
        app.redraw = function () {
            if (busy || version === null) return;
            originalRedraw();
        };
        app.saveSettings = async function () {
            if (busy || version === null) return;
            if (this.editingParticipant !== null || this.editingPrize !== null) {
                alert('Save or cancel the open edit before starting the draw.'); return;
            }
            if (!this.participants.length || !this.prizes.length) {
                alert('Please add at least one participant and one prize.'); return;
            }
            if (baseline.drawnPrizes.some(Boolean) &&
                !confirm('Saving settings resets the shared draw results for everyone. Continue?')) return;
            const state = current();
            state.drawnPrizes = [];
            state.currentDrawIndex = 0;
            setBusy(true);
            let saved = false;
            try {
                await save(state);
                saved = true;
            } catch (error) {
                showSyncState('Failed');
                alert('Settings were not saved: ' + errorText(error) + '. Your edits remain on this page. Refresh only after deciding to discard them.');
            } finally { setBusy(false); }
            if (saved) document.querySelector('.nav-btn[data-page="draw"]').click();
        };
        app.navigatePrize = async function (offset) {
            const index = this.currentDrawIndex + offset;
            if (busy || this.isDrawing || !this.prizes.length || index < 0 || index >= this.prizes.length) return;
            const state = current();
            state.currentDrawIndex = index;
            setBusy(true);
            try { await save(state); }
            catch (error) { showSyncState('Failed'); alert('Navigation was not saved: ' + errorText(error) + '. Refresh the shared draw.'); }
            finally { setBusy(false); }
        };
        app.nextDraw = async function () {
            if (busy || this.isDrawing || !document.getElementById('result').classList.contains('show')) return;
            if (this.currentDrawIndex < this.prizes.length - 1) {
                await this.navigatePrize(1);
            } else if (this.prizes.every((prize, index) => !!this.drawnPrizes[index])) {
                const state = current();
                state.currentDrawIndex = this.prizes.length;
                setBusy(true);
                try { await save(state); alert('All prizes have been drawn!'); }
                catch (error) { showSyncState('Failed'); alert('Progress was not saved: ' + errorText(error) + '. Refresh the shared draw.'); }
                finally { setBusy(false); }
            } else {
                alert('This is the last prize. Use Previous Prize to return to skipped prizes.');
            }
        };
        app.completeDraw = async function () {
            if (!this.isDrawing || busy) return;
            this.stopDrawMusic();
            $('giftBox').classList.remove('drawing');
            const index = this.currentDrawIndex;
            const prize = this.prizes[index];
            const eligible = prize ? this.getEligibleParticipants(prize.restriction, this.isRedrawing) : [];
            if (!eligible.length) {
                this.isDrawing = false;
                this.isRedrawing = false;
                this.updateDrawInfo();
                alert(prize ? 'No eligible participants for this prize!' : 'This prize is no longer available.');
                return;
            }
            const state = current();
            state.drawnPrizes[index] = { prize: copy(prize), winner: copy(eligible[Math.floor(Math.random() * eligible.length)]) };
            setBusy(true);
            try {
                await save(state);
                this.createFallingRibbons();
                if ($('draw').classList.contains('active')) $('result').scrollIntoView({ block: 'nearest' });
            } catch (error) {
                showSyncState('Failed');
                alert('The draw was not confirmed: ' + errorText(error) +
                    '. Refresh to inspect the shared result before trying again.');
            } finally {
                this.isDrawing = false;
                this.isRedrawing = false;
                setBusy(false);
            }
        };
        document.addEventListener('click', event => {
            const nav = event.target.closest('.nav-btn, #settingsToggle');
            if (!nav) return;
            if (busy || app.isDrawing || (version === null && nav.id === 'settingsToggle')) {
                event.preventDefault(); event.stopImmediatePropagation(); return;
            }
            if (nav.classList.contains('nav-btn') && $('settings').classList.contains('active') && dirty()) {
                if (!confirm('Discard unsaved settings changes? The shared draw and browser backup will not be changed.')) {
                    event.preventDefault(); event.stopImmediatePropagation(); return;
                }
                apply({ version, state: baseline });
            }
        }, true);
        window.addEventListener('beforeunload', event => {
            if (dirty() || app.isDrawing || busy) {
                event.preventDefault();
                event.returnValue = '';
            }
        });
    }

    async function connect() {
        if (busy) return;
        setBusy(true);
        try {
            if (!window.supabase) throw new Error('The Supabase library could not be loaded. Check your connection and reload.');
            if (!client) client = window.supabase.createClient(url, key, {
                auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
            });
            $('syncInitialize').hidden = true;
            $('syncRetry').hidden = true;
            message('syncGateStatus', 'Connecting...');
            await openShared();
        } catch (error) {
            showSyncState('Failed');
            message('syncGateStatus', 'Connection failed: ' + errorText(error));
            $('syncGate').hidden = false;
            $('syncRetry').hidden = false;
        } finally {
            setBusy(false);
        }
    }

    function start() {
        $('syncRetry').addEventListener('click', () => version === null ? connect() : refresh());
        $('syncMigrate').addEventListener('click', () => {
            try {
                const saved = localStorage.getItem('prizeDrawSettings');
                if (!saved) throw new Error('No saved settings were found in this browser.');
                const data = JSON.parse(saved);
                const state = validate({ participants: data.participants, prizes: data.prizes,
                    drawnPrizes: [], currentDrawIndex: 0 });
                if (confirm('Copy this browser’s saved participants and prizes to a new shared draw? Existing browser data stays in place. Old draw results were not saved by the app.')) initialize(state);
            } catch (error) {
                message('syncGateStatus', 'Cannot copy browser settings: ' + errorText(error));
            }
        });
        $('syncEmpty').addEventListener('click', () => {
            if (confirm('Create an empty shared draw? This will not delete the browser’s saved settings.')) initialize(emptyState());
        });
        $('syncRefresh').addEventListener('click', refresh);
        setInterval(poll, 5000);
        setInterval(() => showSyncState(syncState), 1000);
        connect();
    }

    return { install, start };
})();
