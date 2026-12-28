import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { SPECIALTIES } from '../data/mock';
import { appointmentApi } from '../services/appointmentApi';
import DoctorAvatar from '../components/DoctorAvatar';
import { IconSearch, IconStar } from '../icons.jsx';

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};
const fadeUp = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.16, 1, 0.3, 1] } },
};

export default function Telemedicine() {
  const navigate = useNavigate();
  // A therapy page links straight to its practitioners (/consult?specialty=Ayurveda).
  // Anything unrecognised falls back to All rather than filtering to nothing.
  const [searchParams] = useSearchParams();
  const requested = searchParams.get('specialty');
  const [specialty, setSpecialty] = useState(
    SPECIALTIES.includes(requested) ? requested : 'All',
  );
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);

  // Search and Sort states
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('default'); // 'default' | 'rating' | 'fee-low' | 'fee-high' | 'experience'

  useEffect(() => {
    async function loadDoctors() {
      try {
        const data = await appointmentApi.getDoctors();
        setDoctors(data);
      } catch (err) {
        console.error('Failed to load doctors', err);
      } finally {
        setLoading(false);
      }
    }
    loadDoctors();
  }, []);

  // Filter & Sort logic
  let filtered = doctors;
  if (specialty !== 'All') {
    filtered = filtered.filter(d => d.specialty.toLowerCase().includes(specialty.toLowerCase()));
  }
  if (searchQuery.trim()) {
    const q = searchQuery.toLowerCase();
    filtered = filtered.filter(d => d.name.toLowerCase().includes(q) || d.specialty.toLowerCase().includes(q));
  }

  if (sortBy === 'rating') {
    filtered = [...filtered].sort((a, b) => b.rating - a.rating);
  } else if (sortBy === 'fee-low') {
    filtered = [...filtered].sort((a, b) => {
      const aFee = parseInt(a.fee.replace(/\D/g, '')) || 0;
      const bFee = parseInt(b.fee.replace(/\D/g, '')) || 0;
      return aFee - bFee;
    });
  } else if (sortBy === 'fee-high') {
    filtered = [...filtered].sort((a, b) => {
      const aFee = parseInt(a.fee.replace(/\D/g, '')) || 0;
      const bFee = parseInt(b.fee.replace(/\D/g, '')) || 0;
      return bFee - aFee;
    });
  } else if (sortBy === 'experience') {
    filtered = [...filtered].sort((a, b) => {
      const aExp = parseInt(a.exp.replace(/\D/g, '')) || 0;
      const bExp = parseInt(b.exp.replace(/\D/g, '')) || 0;
      return bExp - aExp;
    });
  }

  return (
    <div className="screen screen--light">
      {/* Fixed header */}
      <div style={{
        padding: 'calc(env(safe-area-inset-top) + var(--sp-5)) var(--sp-6) var(--sp-4)',
        background: 'var(--clr-surface)',
        borderBottom: '1px solid var(--clr-border)',
        position: 'sticky',
        top: 0,
        zIndex: 'var(--z-sticky)',
      }}>
        <h1 style={{ fontSize: 'var(--text-xl)', fontWeight: 700, color: 'var(--clr-ink)' }}>
          Consult a doctor
        </h1>
        <p style={{ fontSize: 'var(--text-sm)', color: 'var(--clr-ink-muted)', marginTop: 2 }}>
          Verified specialists for women's care
        </p>

        {/* Specialty filter */}
        <div style={{ display: 'flex', flexShrink: 0, gap: 'var(--sp-2)', overflowX: 'auto', marginTop: 'var(--sp-4)', paddingBottom: 2, scrollbarWidth: 'none' }}>
          {SPECIALTIES.map(s => (
            <button
              key={s}
              className={`chip chip--sm${specialty === s ? ' chip--active' : ''}`}
              onClick={() => setSpecialty(s)}
            >
              {s}
            </button>
          ))}
        </div>

        {/* Search and Sort controls */}
        <div style={{ display: 'flex', gap: 'var(--sp-2)', marginTop: 'var(--sp-3)' }}>
          <div style={{ flex: 1, position: 'relative' }}>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name..."
              style={{
                width: '100%',
                padding: 'var(--sp-2) var(--sp-3) var(--sp-2) var(--sp-8)',
                borderRadius: 'var(--radius-md)',
                border: '1.5px solid var(--clr-border)',
                background: 'var(--clr-surface-2)',
                color: 'var(--clr-ink)',
                fontSize: 'var(--text-sm)',
                outline: 'none'
              }}
            />
            <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', display: 'flex', color: 'var(--clr-ink-subtle)' }}><IconSearch size={15} /></span>
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{
              padding: 'var(--sp-2) var(--sp-3)',
              borderRadius: 'var(--radius-md)',
              border: '1.5px solid var(--clr-border)',
              background: 'var(--clr-surface-2)',
              color: 'var(--clr-ink)',
              fontSize: 'var(--text-xs)',
              fontWeight: 600,
              outline: 'none',
              cursor: 'pointer'
            }}
          >
            <option value="default">Sort: Default</option>
            <option value="rating">Highest Rating</option>
            <option value="fee-low">Fee: Low to High</option>
            <option value="fee-high">Fee: High to Low</option>
            <option value="experience">Most Experience</option>
          </select>
        </div>
      </div>

      {/* Doctor list */}
      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 'var(--sp-12) 0', flex: 1 }}>
          <div className="spinner"></div>
        </div>
      ) : (
        <motion.div
          variants={stagger}
          initial="hidden"
          animate="show"
          style={{ padding: 'var(--sp-5) var(--sp-6)', display: 'flex', flexDirection: 'column', gap: 'var(--sp-3)' }}
        >
          <AnimatePresence mode="popLayout">
            {filtered.map(doc => {
              const videoFeeNum = parseInt(doc.fee.replace(/\D/g, '')) || 0;
              const chatFeeNum = Math.round(videoFeeNum / 3);
              return (
                <motion.div
                  key={doc.id}
                  variants={fadeUp}
                  layout
                  exit={{ opacity: 0, scale: 0.96 }}
                >
                  <div className="doctor-card" onClick={() => navigate(`/doctor/${doc.id}`)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && navigate(`/doctor/${doc.id}`)}>
                    <DoctorAvatar doctor={doc} size={56} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="doctor-name">{doc.name}</div>
                      <div className="doctor-specialty">{doc.specialty}</div>
                      <div className="doctor-meta">
                        <span className="doctor-rating"><IconStar size={13} fill="currentColor" strokeWidth={0} /> {doc.rating}</span>
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--clr-ink-subtle)' }}>·</span>
                        <span className="doctor-avail">{doc.nextSlot}</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 'var(--sp-2)', flexShrink: 0 }}>
                      <span style={{ fontSize: 'var(--text-base)', fontWeight: 700, color: 'var(--clr-ink)' }}>{doc.fee}</span>
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--clr-ink-subtle)' }}>{doc.exp} exp</span>
                      {doc.phone && <span style={{ fontSize: 9, color: 'var(--clr-success)', fontWeight: 600 }}>Chat: ₹{chatFeeNum}</span>}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>

          {filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: 'var(--sp-12) var(--sp-6)', color: 'var(--clr-ink-muted)' }}>
              <div style={{ color: 'var(--clr-ink-subtle)', display: 'flex', justifyContent: 'center', marginBottom: 'var(--sp-4)' }}><IconSearch size={44} /></div>
              <p style={{ fontWeight: 600, color: 'var(--clr-ink)' }}>No doctors found</p>
              <p style={{ fontSize: 'var(--text-sm)', marginTop: 'var(--sp-2)' }}>Try a different specialty or search term</p>
            </div>
          )}
        </motion.div>
      )}

    </div>
  );
}
