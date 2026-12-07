/* The public key identifies the project; access is enforced by the database. */
const prizeDrawSync = (() => {
    const url = 'https://uawjpdaaxewssdtfnadj.supabase.co';
    const keyStorage = 'prizeDrawSupabasePublicKey';
    let app, client, version = null, baseline = null, userId = null, busy = false;
    let polling = false;
    const $ = id => document.getElementById(id);
    const copy = value => JSON.parse(JSON.stringify(value));
    const message = (id, text) => { $(id).textContent = text; };
    const emptyState = () => ({ participants: [], prizes: [], drawnPrizes: [], currentDrawIndex: 0 });

    function validKey(key) {
        if (key.startsWith('sb_publishable_')) return true;
        try {
            const part = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
            return JSON.parse(atob(part)).role === 'anon';
        } catch (error) {
            return false;
        }
    }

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
        document.querySelectorAll('#settings input, #settings select, #settings button, #syncRefresh, #syncSignOut').forEach(el => {
            if (value) {
                el.dataset.syncDisabled = el.disabled ? '1' : '0';
                el.disabled = true;
            } else if (el.dataset.syncDisabled !== undefined) {
                el.disabled = el.dataset.syncDisabled === '1';
                delete el.dataset.syncDisabled;
            }
        });
        if (!value) app.updateDrawInfo();
    }

    async function save(state) {
        validate(state);
        const row = await rpc('prize_draw_save', { p_expected_version: version, p_state: state });
        if (!row) throw new Error('The server did not confirm the save.');
        apply(row);
        message('syncStatus', 'Shared draw saved.');
    }

    function errorText(error) {
        return (error && error.message) || 'Unknown connection error';
    }

    async function openShared() {
        const row = await rpc('prize_draw_read');
        if (row) {
            apply(row);
            $('syncGate').hidden = true;
            message('syncStatus', 'Shared draw connected. Browser settings remain untouched.');
        } else {
            $('syncSignIn').hidden = true;
            $('syncInitialize').hidden = false;
            message('syncGateStatus', '');
        }
    }

    async function initialize(state) {
        if (busy) return;
        setBusy(true);
        try {
            const row = await rpc('prize_draw_initialize', { p_state: validate(state) });
            if (!row) throw new Error('The server did not confirm initialization.');
            apply(row);
            $('syncGate').hidden = true;
            message('syncStatus', 'Shared draw initialized. Browser settings remain untouched.');
        } catch (error) {
            message('syncGateStatus', 'Could not initialize: ' + errorText(error) +
                ' If another organizer initialized the draw, sign out and sign in again to inspect it.');
        } finally {
            setBusy(false);
        }
    }

    async function refresh() {
        if (busy || app.isDrawing) return;
        if (dirty() && !confirm('Discard the unsaved changes currently on this page and load the shared draw? The saved browser settings will not be deleted.')) return;
        setBusy(true);
        try {
            const row = await rpc('prize_draw_read');
            if (!row) throw new Error('The shared draw no longer exists.');
            apply(row);
            message('syncStatus', 'Shared draw refreshed.');
        } catch (error) {
            message('syncStatus', 'Refresh failed: ' + errorText(error));
        } finally {
            setBusy(false);
        }
    }

    async function poll() {
        if (!client || version === null || busy || polling || app.isDrawing ||
            $('settings').classList.contains('active') || dirty() || !$('syncGate').hidden) return;
        polling = true;
        const reader = client;
        const readerId = userId;
        try {
            const row = await rpc('prize_draw_read');
            if (!row) throw new Error('The shared draw no longer exists.');
            if (client === reader && userId === readerId && version !== null && $('syncGate').hidden &&
                !busy && !app.isDrawing && !$('settings').classList.contains('active') && !dirty() &&
                Number(row.version) > version) {
                apply(row);
                message('syncStatus', 'Shared draw updated from another device.');
            }
        } catch (error) {
            message('syncStatus', 'Sync failed: ' + errorText(error) + '. Refresh or sign in again.');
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
                !confirm('Saving settings resets the shared draw results for every organizer. Continue?')) return;
            const state = current();
            state.drawnPrizes = [];
            state.currentDrawIndex = 0;
            setBusy(true);
            let saved = false;
            try {
                await save(state);
                saved = true;
            } catch (error) {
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
            catch (error) { alert('Navigation was not saved: ' + errorText(error) + '. Refresh the shared draw.'); }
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
                catch (error) { alert('Progress was not saved: ' + errorText(error) + '. Refresh the shared draw.'); }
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
            if (busy || app.isDrawing) {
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

    async function signOut() {
        if (busy || app.isDrawing) return;
        if (dirty() && !confirm('Discard unsaved changes and sign out? The saved browser settings will not be deleted.')) return;
        setBusy(true);
        try {
            const result = await client.auth.signOut();
            if (result.error) throw result.error;
            version = null;
            baseline = null;
            userId = null;
            app.participants = []; app.prizes = []; app.drawnPrizes = []; app.currentDrawIndex = 0;
            app.updateParticipantsList(); app.updatePrizesList(); app.updateNewPrizeEligibility(); app.updateUI();
            $('syncGate').hidden = false;
            $('syncSignIn').hidden = false;
            $('syncInitialize').hidden = true;
            $('syncPassword').value = '';
            message('syncGateStatus', 'Signed out.');
        } catch (error) {
            alert('Sign out failed: ' + errorText(error));
        } finally {
            setBusy(false);
        }
    }

    function start() {
        $('syncKey').value = localStorage.getItem(keyStorage) || '';
        $('syncSignIn').addEventListener('submit', async event => {
            event.preventDefault();
            if (busy) return;
            const key = $('syncKey').value.trim();
            if (!validKey(key)) {
                message('syncGateStatus', 'Enter a publishable key or legacy anon key, never a secret or service-role key.');
                return;
            }
            if (!window.supabase) {
                message('syncGateStatus', 'The Supabase library could not be loaded. Check your connection and reload.');
                return;
            }
            setBusy(true);
            try {
                client = window.supabase.createClient(url, key);
                const result = await client.auth.signInWithPassword({
                    email: $('syncEmail').value.trim(), password: $('syncPassword').value
                });
                $('syncPassword').value = '';
                if (result.error) throw result.error;
                if (!result.data.user) throw new Error('No signed-in user was returned.');
                if (userId && userId !== result.data.user.id && dirty()) {
                    throw new Error('Sign in as the same organizer to preserve unsaved changes.');
                }
                userId = result.data.user.id;
                localStorage.setItem(keyStorage, key);
                if (version !== null && dirty()) {
                    await rpc('prize_draw_read');
                    $('syncGate').hidden = true;
                    message('syncStatus', 'Signed in. Unsaved changes remain; refresh only to discard them.');
                } else {
                    await openShared();
                }
            } catch (error) {
                message('syncGateStatus', 'Sign-in or access failed: ' + errorText(error));
            } finally { setBusy(false); }
        });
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
        $('syncSignOut').addEventListener('click', signOut);
        $('syncGateSignOut').addEventListener('click', signOut);
        setInterval(poll, 5000);
    }

    return { install, start };
})();
