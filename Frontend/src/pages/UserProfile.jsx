import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { User, Shield, ChevronLeft, Mail, Key } from 'lucide-react';

export default function UserProfile({ user, onBack }) {
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordState, setPasswordState] = useState({ current: '', new: '', confirm: '' });
  const [passwordMessage, setPasswordMessage] = useState(null);

  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (passwordState.new !== passwordState.confirm) {
      setPasswordMessage({ type: 'error', text: 'Passwords do not match.' });
      return;
    }
    // Mocking an API call
    setPasswordMessage({ type: 'success', text: 'Password successfully updated!' });
    setTimeout(() => {
      setIsChangingPassword(false);
      setPasswordMessage(null);
      setPasswordState({ current: '', new: '', confirm: '' });
    }, 2000);
  };
  return (
    <div className="app" style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <nav className="navbar" style={{ justifyContent: 'flex-start', gap: '1rem' }}>
        <button onClick={onBack} className="btn btn-ghost" style={{ padding: '6px 12px' }}>
          <ChevronLeft size={16} /> Back to Dashboard
        </button>
        <div className="navbar-logo" style={{ marginLeft: 'auto' }}>
          Profile Settings
        </div>
      </nav>
      
      <div className="content-area" style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: '4rem' }}>
        <motion.div 
          className="profile-card" 
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
        >
          <div className="profile-header" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', marginBottom: '2.25rem' }}>
          <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            <div className="profile-avatar-lg">
              {user?.name ? user.name.charAt(0).toUpperCase() : (user?.username || user?.email || 'U')[0].toUpperCase()}
            </div>
            </motion.div>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 600 }}>{user?.username || 'User'}</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--text-secondary)', marginTop: '4px', fontSize: '0.85rem' }}>
                <Mail size={14} /> {user?.email}
              </div>
            </div>
          </div>
          
          <h3 style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '1rem', color: 'var(--text-primary)' }}>Preferences</h3>
          
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div className="profile-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div className="profile-row-icon">
                  <Shield size={18} />
                </div>
                <div>
                  <div style={{ fontWeight: 500, fontSize: '0.92rem' }}>Data Privacy</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Opt-out of AI training on your documents</div>
                </div>
              </div>
              <label className="switch">
                <input type="checkbox" defaultChecked />
                <span className="slider"></span>
              </label>
            </div>
            
            <div className="profile-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div className="profile-row-icon">
                    <User size={18} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 500, fontSize: '0.92rem' }}>Account Security</div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Change password and security settings</div>
                  </div>
                </div>
                <button 
                  type="button"
                  className="btn btn-ghost" 
                  onClick={() => setIsChangingPassword(!isChangingPassword)}
                >
                  {isChangingPassword ? 'Cancel' : 'Manage'}
                </button>
              </div>

              <AnimatePresence>
                {isChangingPassword && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    style={{ overflow: 'hidden', marginTop: '1rem' }}
                  >
                    <form onSubmit={handlePasswordSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '1rem', borderTop: '1px solid var(--border)' }}>
                      <div className="input-group">
                        <label>Current Password</label>
                        <div className="input-with-icon">
                          <Key size={16} className="input-icon" />
                          <input 
                            type="password" 
                            required
                            value={passwordState.current}
                            onChange={(e) => setPasswordState({...passwordState, current: e.target.value})}
                            placeholder="Enter current password" 
                          />
                        </div>
                      </div>
                      <div className="input-group">
                        <label>New Password</label>
                        <div className="input-with-icon">
                          <Key size={16} className="input-icon" />
                          <input 
                            type="password" 
                            required
                            value={passwordState.new}
                            onChange={(e) => setPasswordState({...passwordState, new: e.target.value})}
                            placeholder="Enter new password" 
                          />
                        </div>
                      </div>
                      <div className="input-group">
                        <label>Confirm New Password</label>
                        <div className="input-with-icon">
                          <Key size={16} className="input-icon" />
                          <input 
                            type="password" 
                            required
                            value={passwordState.confirm}
                            onChange={(e) => setPasswordState({...passwordState, confirm: e.target.value})}
                            placeholder="Confirm new password" 
                          />
                        </div>
                      </div>

                      {passwordMessage && (
                        <div style={{ fontSize: '0.8rem', color: passwordMessage.type === 'error' ? 'var(--red)' : 'var(--green)' }}>
                          {passwordMessage.text}
                        </div>
                      )}

                      <button type="submit" className="btn btn-primary" style={{ alignSelf: 'flex-end', marginTop: '0.5rem' }}>
                        Update Password
                      </button>
                    </form>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
