/* This key is public. The shared draw can be read and edited without signing in. */
const prizeDrawSync = (() => {
    const url = 'https://uawjpdaaxewssdtfnadj.supabase.co';
    const key = 'sb_publishable_ChZAfDbXzfEy75ABFVn1iA_dHfkArP8';
    let app, client, version = null, baseline = null, busy = false;
    let polling = false;
    const $ = id => document.getElementById(id);
    const copy = value => JSON.parse(JSON.stringify(value));
    const message = (id, text) => { $(id).textContent = text; };
    const emptyState = () => ({ participants: [], prizes: [], drawnPrizes: [], drawnParticipantHistory: [], currentDrawIndex: 0,
        year: '', shakeSeconds: 5, oneWinPerParticipant: true });

    function validate(state) {
        if (!state || !Array.isArray(state.participants) || !Array.isArray(state.prizes) ||
            !Array.isArray(state.drawnPrizes) || !Number.isSafeInteger(state.currentDrawIndex) ||
            state.currentDrawIndex < 0 || state.currentDrawIndex > state.prizes.length ||
            state.drawnPrizes.length > state.prizes.length ||
            (state.year !== undefined && (typeof state.year !== 'string' || !/^(\d{4})?$/.test(state.year))) ||
            (state.shakeSeconds !== undefined && (!Number.isInteger(state.shakeSeconds) ||
                state.shakeSeconds < 1 || state.shakeSeconds > 60)) ||
            (state.oneWinPerParticipant !== undefined && typeof state.oneWinPerParticipant !== 'boolean') ||
            (state.drawnParticipantHistory !== undefined && (!Array.isArray(state.drawnParticipantHistory) ||
                !state.drawnParticipantHistory.every(p => p && typeof p.name === 'string' && typeof p.company === 'string'))) ||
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
            drawnPrizes: app.drawnPrizes, drawnParticipantHistory: app.drawnParticipantHistory, currentDrawIndex: app.currentDrawIndex,
            year: app.year, shakeSeconds: app.shakeSeconds, oneWinPerParticipant: app.oneWinPerParticipant });
    }

    function dirty() {
        return baseline !== null && (app.editingParticipant !== null || app.editingPrize !== null ||
            $('shakeSeconds').value !== String(app.shakeSeconds) ||
            $('oneWinPerParticipant').checked !== app.oneWinPerParticipant ||
            JSON.stringify(current()) !== JSON.stringify(baseline));
    }

    function apply(row) {
        if (!row || !Number.isSafeInteger(Number(row.version)) || Number(row.version) < 1) {
            throw new Error('The server returned an invalid draw version.');
        }
        const state = copy(validate(row.state));
        version = Number(row.version);
        app.participants = state.participants;
        app.prizes = state.prizes;
        app.drawnPrizes = state.drawnPrizes;
        app.drawnParticipantHistory = state.drawnParticipantHistory === undefined ? [] : state.drawnParticipantHistory;
        app.currentDrawIndex = state.currentDrawIndex;
        app.year = state.year === undefined ? '' : state.year;
        $('partyYear').value = app.year;
        app.shakeSeconds = state.shakeSeconds === undefined ? 5 : state.shakeSeconds;
        $('shakeSeconds').value = String(app.shakeSeconds);
        app.oneWinPerParticipant = state.oneWinPerParticipant === undefined ? true : state.oneWinPerParticipant;
        $('oneWinPerParticipant').checked = app.oneWinPerParticipant;
        baseline = current();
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
        document.querySelectorAll('#settings input, #settings select, #settings button, #syncRetry, #syncMigrate, #syncEmpty').forEach(el => {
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
        $('syncGate').hidden = true;
        $('syncRetry').hidden = true;
    }

    function errorText(error) {
        return (error && error.message) || 'Unknown connection error';
    }

    function showSyncFailure(text) {
        message('syncGateStatus', text);
        $('syncGate').hidden = false;
        $('syncRetry').hidden = false;
    }

    async function openShared() {
        const row = await rpc('public_prize_draw_read');
        if (row) {
            apply(row);
            $('syncGate').hidden = true;
        } else {
            $('syncGate').hidden = false;
            $('syncInitialize').hidden = false;
            message('syncGateStatus', '');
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
        } catch (error) {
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
        } catch (error) {
            showSyncFailure('Refresh failed: ' + errorText(error));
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
        } catch (error) {
            showSyncFailure('Sync failed: ' + errorText(error));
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
        app.resetDraw = async function () {
            if (busy || version === null || this.isDrawing) return;
            if (dirty()) {
                alert('Save or discard your unsaved settings changes before resetting the draw.');
                return;
            }
            if (!baseline.drawnPrizes.some(Boolean) && !baseline.drawnParticipantHistory.length &&
                baseline.currentDrawIndex === 0) {
                alert('The draw is already reset.');
                return;
            }
            if (!confirm('Reset the shared draw for everyone? This permanently clears all winners and draw history and returns to the first prize. Participants, prizes, and settings will be kept.')) return;
            const state = copy(baseline);
            state.drawnPrizes = [];
            state.drawnParticipantHistory = [];
            state.currentDrawIndex = 0;
            setBusy(true);
            try {
                await save(state);
                alert('The shared draw has been reset.');
            } catch (error) {
                showSyncFailure('The draw was not reset: ' + errorText(error) + '. Use Retry connection to inspect the shared draw.');
                alert('The draw was not reset: ' + errorText(error) + '. Refresh to inspect the shared draw before trying again.');
            } finally { setBusy(false); }
        };
        app.saveSettings = async function () {
            if (busy || version === null) return;
            if (!/^(\d{4})?$/.test(this.year)) {
                alert('Enter a four-digit year, or leave it blank.');
                return;
            }
            const seconds = $('shakeSeconds').valueAsNumber;
            if (!Number.isInteger(seconds) || seconds < 1 || seconds > 60) {
                alert('Enter a whole number of seconds between 1 and 60.');
                return;
            }
            if (this.editingParticipant !== null || this.editingPrize !== null) {
                alert('Save or cancel the open edit before starting the draw.'); return;
            }
            const state = current();
            state.shakeSeconds = seconds;
            state.oneWinPerParticipant = $('oneWinPerParticipant').checked;
            const preserveResults =
                JSON.stringify({ ...state, oneWinPerParticipant: baseline.oneWinPerParticipant }) === JSON.stringify(baseline);
            if (!preserveResults && (!this.participants.length || !this.prizes.length)) {
                if (!confirm('Save these settings with no ' +
                    (!this.participants.length && !this.prizes.length ? 'participants or prizes' :
                        !this.participants.length ? 'participants' : 'prizes') +
                    '? This updates the shared draw for everyone and resets its results. The draw cannot start until both lists have entries.')) return;
            } else if (!preserveResults && baseline.drawnPrizes.some(Boolean) &&
                !confirm('Saving settings resets the shared draw results for everyone. Continue?')) return;
            if (!preserveResults) {
                state.drawnPrizes = [];
                state.drawnParticipantHistory = [];
                state.currentDrawIndex = 0;
            }
            setBusy(true);
            let saved = false;
            try {
                await save(state);
                saved = true;
            } catch (error) {
                showSyncFailure('Settings were not saved: ' + errorText(error) + '. Your edits remain on this page. Use Retry connection only after deciding to discard them.');
                alert('Settings were not saved: ' + errorText(error) + '. Your edits remain on this page.');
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
            catch (error) {
                showSyncFailure('Navigation was not saved: ' + errorText(error) + '. Use Retry connection to reload the shared draw.');
                alert('Navigation was not saved: ' + errorText(error));
            }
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
                catch (error) {
                    showSyncFailure('Progress was not saved: ' + errorText(error) + '. Use Retry connection to reload the shared draw.');
                    alert('Progress was not saved: ' + errorText(error));
                }
                finally { setBusy(false); }
            } else {
                alert('This is the last prize. Use Previous Prize to return to skipped prizes.');
            }
        };
        app.completeDraw = async function () {
            if (!this.isDrawing || busy) return;
            this.stopDrawMusic();
            const index = this.currentDrawIndex;
            const prize = this.prizes[index];
            const eligible = prize ? this.getEligibleParticipants(prize.restriction) : [];
            if (!eligible.length) {
                $('giftBox').classList.remove('drawing', 'reveal-wait');
                this.isDrawing = false;
                this.isRedrawing = false;
                this.updateDrawInfo();
                alert(prize ? 'No eligible participants for this prize!' : 'This prize is no longer available.');
                return;
            }
            const state = current();
            const winner = eligible[Math.floor(Math.random() * eligible.length)];
            this.rememberDrawnParticipants(state.drawnParticipantHistory, state.drawnPrizes, winner);
            state.drawnPrizes[index] = { prize: copy(prize), winner: copy(winner) };
            setBusy(true);
            try {
                await save(state);
                this.pendingResultReveal = true;
                this.createFallingRibbons();
            } catch (error) {
                $('giftBox').classList.remove('drawing', 'reveal-wait');
                showSyncFailure('The draw was not confirmed: ' + errorText(error) + '. Use Retry connection to inspect the shared result.');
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
                    drawnPrizes: [], drawnParticipantHistory: [], currentDrawIndex: 0, year: data.year === undefined ? '' : data.year,
                    shakeSeconds: data.shakeSeconds === undefined ? 5 : data.shakeSeconds,
                    oneWinPerParticipant: data.oneWinPerParticipant === undefined ? true : data.oneWinPerParticipant });
                if (confirm('Copy this browser’s saved participants and prizes to a new shared draw? Existing browser data stays in place. Old draw results were not saved by the app.')) initialize(state);
            } catch (error) {
                message('syncGateStatus', 'Cannot copy browser settings: ' + errorText(error));
            }
        });
        $('syncEmpty').addEventListener('click', () => {
            if (confirm('Create an empty shared draw? This will not delete the browser’s saved settings.')) initialize(emptyState());
        });
        setInterval(poll, 5000);
        connect();
    }

    return { install, start };
})();
