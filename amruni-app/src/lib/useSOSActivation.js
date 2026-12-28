import { useApp } from '../context/AppContext';
import { mapsLink, smsBod, fireSmsBurst, watchLocation } from './sos';
import { conditionLabel } from '../data/conditions';
import { lifeContext } from './lifeContext';
import { api } from '../services/api';
import { warn } from './haptics';
import { useToast } from '../components/Toast';

export function useSOSActivation() {
  const { state, dispatch, sosSession } = useApp();
  const toast = useToast();

  /**
   * `test` sends the same message, marked plainly as a drill, and never opens a
   * session or calls the backend alert path. An emergency button nobody has
   * ever pressed is a button nobody trusts — and the first press should not be
   * during the emergency.
   */
  async function activateSOS({ test = false } = {}) {
    const userName = state.user.name || "Someone";
    const contacts = state.sos.contacts || [];
    if (!contacts.length) {
      toast('No saved contacts. Call for help directly.', { icon: 'warning' });
      return false;
    }
    // What a responder asks for first. Already on her chart; it just wasn't
    // being carried.
    const ctx = lifeContext(state);
    const medical = {
      pregnancy: ctx.isPregnant
        ? { weeks: ctx.weeks, trimester: ctx.trimester }
        : ctx.postpartumLikely ? { recentlyPregnant: true } : null,
      bloodGroup: state.health?.bloodGroup ?? null,
      allergies: state.health?.allergies ?? [],
      conditions: state.health?.conditions ?? [],
    };

    const session = new AbortController();
    if (!test) {
      if (sosSession.current) {
        toast('An SOS session is already open. Check its status before retrying.');
        return false;
      }
      sosSession.current = session;
      // 1. Dispatch activate IMMEDIATELY so the UI reflects the SOS state
      const startedAt = new Date().toISOString();
      dispatch({ type: 'SOS_ACTIVATE', payload: { startedAt, coords: null } });

      // 2. Haptic
      warn();

      // 3. Auto-cancel after 30 minutes
      const timer = setTimeout(cancelSOS, 30 * 60 * 1000);
      session.signal.addEventListener('abort', () => clearTimeout(timer));
    }

    // Helper to run the rest of the flow with or without coords
    const proceedWithCoords = async (coords) => {
      if (session.signal.aborted) return false;
      if (coords && !test) {
        dispatch({ type: 'SOS_UPDATE_COORDS', payload: coords });
        // Start live watch
        const stop = watchLocation(
          newCoords => dispatch({ type: 'SOS_UPDATE_COORDS', payload: newCoords }),
          err => console.warn('GPS watch error:', err)
        );
        session.signal.addEventListener('abort', stop);
      }

      const link = coords ? mapsLink(coords) : 'Location unavailable (No GPS signal)';

      const message = smsBod(userName, link, {
        ...medical, conditions: medical.conditions.map(conditionLabel),
      }, { test });
      if (test) {
        fireSmsBurst(contacts, message);
        toast('Finish sending in your SMS app. Delivery is unconfirmed.');
        return false;
      }
      let accepted = [];
      try {
        const result = await api.post('/me/sos/dispatch', {
          message, contactIds: contacts.map(c => c.id),
        }, { timeout: 16000, signal: session.signal });
        accepted = Array.isArray(result.data.accepted) ? result.data.accepted : [];
      } catch {
        // A timeout is ambiguous. Never retry emergency messages silently.
      }
      if (session.signal.aborted) return false;
      const remaining = contacts.filter(c => !accepted.includes(c.phone));
      if (remaining.length) {
        toast('SMS unconfirmed for ' + remaining.length + '. Call directly or finish sending in Messages.', { icon: 'warning' });
        fireSmsBurst(remaining, message);
      } else {
        toast('SMS provider accepted the alert. Delivery is unconfirmed.');
      }
      return remaining.length === 0;
    };

    const coords = await new Promise(resolve => {
      if (!navigator.geolocation || !window.isSecureContext) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null), { timeout: 5000, enableHighAccuracy: true }
      );
    });
    return proceedWithCoords(coords);
  }

  function cancelSOS() {
    sosSession.current?.abort();
    sosSession.current = null;
    dispatch({ type: 'SOS_CANCEL' });
    toast('Session ended. Messages already submitted cannot be recalled.', { icon: 'check' });
  }

  return { activateSOS, cancelSOS };
}
