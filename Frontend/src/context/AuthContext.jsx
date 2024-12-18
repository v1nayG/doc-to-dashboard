import { createContext, useState, useEffect } from 'react';
import axios from 'axios';

const AuthContext = createContext();
const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [oauthProviders, setOauthProviders] = useState({ google: false, github: false });

    // Set auth token for axios requests
    const setAuthToken = (token) => {
        if (token) {
            axios.defaults.headers.common['Authorization'] = `Bearer ${token}`;
            localStorage.setItem('token', token);
        } else {
            delete axios.defaults.headers.common['Authorization'];
            localStorage.removeItem('token');
        }
    };

    useEffect(() => {
        const initAuth = async () => {
            // Load configured OAuth providers in parallel
            axios.get(`${API_BASE}/auth/providers`)
                .then(res => setOauthProviders(res.data || { google: false, github: false }))
                .catch(() => {});

            const params = new URLSearchParams(window.location.search);
            const oauthCode = params.get('oauth_code');
            const oauthError = params.get('oauth_error');

            if (oauthCode || oauthError) {
                window.history.replaceState({}, '', window.location.pathname);
            }

            if (oauthError) {
                setError(oauthError);
                setLoading(false);
                return;
            }

            if (oauthCode) {
                try {
                    const res = await axios.post(`${API_BASE}/auth/oauth/exchange`, { code: oauthCode });
                    setAuthToken(res.data.token);
                    setUser({
                        _id: res.data._id,
                        username: res.data.username,
                        email: res.data.email,
                        avatarUrl: res.data.avatarUrl || '',
                        authProviders: res.data.authProviders || []
                    });
                } catch (err) {
                    setAuthToken(null);
                    setUser(null);
                    setError(err.response?.data?.error || 'Social sign-in failed. Please try again.');
                } finally {
                    setLoading(false);
                }
                return;
            }

            const token = localStorage.getItem('token');
            if (token) {
                setAuthToken(token);
                try {
                    const res = await axios.get(`${API_BASE}/auth/me`);
                    setUser(res.data);
                } catch (err) {
                    setAuthToken(null);
                    setUser(null);
                }
            }
            setLoading(false);
        };
        initAuth();
    }, []);

    // Register user
    const register = async (username, email, password) => {
        try {
            setError(null);
            const res = await axios.post(`${API_BASE}/auth/register`, { username, email, password });
            setAuthToken(res.data.token);
            setUser({
                _id: res.data._id,
                username: res.data.username,
                email: res.data.email,
                avatarUrl: res.data.avatarUrl || '',
                authProviders: res.data.authProviders || ['local']
            });
            return true;
        } catch (err) {
            setError(err.response?.data?.error || 'Registration failed');
            return false;
        }
    };

    // Login user
    const login = async (email, password) => {
        try {
            setError(null);
            const res = await axios.post(`${API_BASE}/auth/login`, { email, password });
            setAuthToken(res.data.token);
            setUser({
                _id: res.data._id,
                username: res.data.username,
                email: res.data.email,
                avatarUrl: res.data.avatarUrl || '',
                authProviders: res.data.authProviders || ['local']
            });
            return true;
        } catch (err) {
            setError(err.response?.data?.error || 'Login failed');
            return false;
        }
    };

    // Start OAuth 2.0 + PKCE flow
    const startOAuth = (provider) => {
        setError(null);
        const origin = encodeURIComponent(window.location.origin);
        window.location.assign(`${API_BASE}/auth/oauth/${provider}?origin=${origin}`);
    };

    // Logout user
    const logout = () => {
        setAuthToken(null);
        setUser(null);
    };

    return (
        <AuthContext.Provider value={{
            user,
            loading,
            error,
            oauthProviders,
            register,
            login,
            logout,
            startOAuth,
            setError
        }}>
            {children}
        </AuthContext.Provider>
    );
};

export default AuthContext;
