import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import { AuthService, ExpiredLoginError, LoginOptions, UnknownLoginResponseError, User } from '../services/auth';
import { apiService } from '../services/api';
import { useTokenRefresh } from '../hooks/useTokenRefresh';
import { parseJwtToken, extractUserFromToken } from '../utils/jwtParser';

export interface CompletedLoginResult {
    user: User;
    /** Path in this app to continue at. */
    returnTo: string;
}

interface AuthContextType {
    user: User | null;
    isAuthenticated: boolean;
    isLoading: boolean;
    /** Sends the browser to Keycloak's login page (or sign-up page). */
    login: (options?: LoginOptions) => Promise<void>;
    /**
     * Finishes signing in on the callback page with its query string. Resolves to null when the
     * browser is on its way back to Keycloak to sign in again.
     */
    completeLogin: (search: string) => Promise<CompletedLoginResult | null>;
    /** Signs out of this app and of Keycloak. */
    signOut: () => void;
    refreshToken: () => Promise<any>;
    refreshCurrentUser: () => Promise<User | null>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
    children: ReactNode;
}

function getUserFromAccessToken(): User | null {
    const accessToken = AuthService.getAccessToken();
    if (!accessToken) return null;

    const tokenData = parseJwtToken(accessToken);
    if (!tokenData) return null;

    const extractedUser = extractUserFromToken(tokenData);
    return {
        id: Date.now().toString(),
        username: extractedUser.username || 'user',
        email: extractedUser.email,
        name: extractedUser.name,
        givenName: extractedUser.givenName,
        familyName: extractedUser.familyName,
        emailVerified: extractedUser.emailVerified,
        scope: extractedUser.scope,
    };
}

/**
 * Reads preferred_username from the current JWT token.
 * Falls back to the email-prefix if the token is unavailable.
 */
function getUsernameFromToken(fallbackEmail?: string): string {
    const token = AuthService.getAccessToken();
    if (token) {
        const parsed = parseJwtToken(token);
        if (parsed?.preferred_username) return parsed.preferred_username;
    }
    return fallbackEmail?.split('@')[0] || 'user';
}

/**
 * Whether Keycloak has confirmed the user's e-mail address, from the access token. The backend's
 * own flag only tracked the one-time codes of its removed sign-up.
 */
function isEmailVerifiedInToken(): boolean | undefined {
    const token = AuthService.getAccessToken();
    const verified = token ? parseJwtToken(token)?.email_verified : undefined;
    return typeof verified === 'boolean' ? verified : undefined;
}

export function AuthProvider({ children }: Readonly<AuthProviderProps>) {
    const [user, setUser] = useState<User | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const { refreshToken } = useTokenRefresh();

    /** The user from the backend, or from the access token's claims if the backend fails. */
    const fetchUserFromApi = useCallback(async (): Promise<User | null> => {
        try {
            const { data } = await apiService.getUserInfo();
            return {
                id: String(data.id),
                username: getUsernameFromToken(data.email),
                email: data.email,
                name: `${data.firstName ?? ''} ${data.lastName ?? ''}`.trim() || data.email,
                givenName: data.firstName,
                familyName: data.lastName,
                emailVerified: isEmailVerifiedInToken(),
            };
        } catch {
            return getUserFromAccessToken();
        }
    }, []);

    useEffect(() => {
        const checkAuth = async () => {
            try {
                if (!AuthService.isAuthenticated()) return;

                const currentUser = AuthService.getCurrentUser();
                if (currentUser) {
                    setUser(currentUser);
                    return;
                }

                const fetchedUser = await fetchUserFromApi();
                if (fetchedUser) {
                    AuthService.setCurrentUser(fetchedUser);
                    setUser(fetchedUser);
                }
            } catch (error) {
                console.error('Auth check failed:', error);
                AuthService.signOut();
            } finally {
                setIsLoading(false);
            }
        };

        void checkAuth();
        const onSignOut = () => setUser(null);
        globalThis.addEventListener('auth:signout', onSignOut);
        return () => {
            globalThis.removeEventListener('auth:signout', onSignOut);
        };
    }, [fetchUserFromApi]);

    const login = useCallback((options?: LoginOptions) => AuthService.login(options), []);

    /** For a callback that can't sign in itself: the session this browser already has, if any. */
    const continueSession = useCallback(async (returnTo: string): Promise<CompletedLoginResult | null> => {
        if (!AuthService.isAuthenticated()) return null;
        const currentUser = AuthService.getCurrentUser() ?? await fetchUserFromApi();
        if (!currentUser) return null;
        AuthService.setCurrentUser(currentUser);
        setUser(currentUser);
        return { user: currentUser, returnTo };
    }, [fetchUserFromApi]);

    const completeLogin = useCallback(async (search: string): Promise<CompletedLoginResult | null> => {
        let returnTo: string;
        try {
            ({ returnTo } = await AuthService.completeLogin(search));
        } catch (error) {
            // A response that was used already (e.g. the Back button after signing in) or a
            // sign-in another tab finished: the browser may be signed in by now.
            if (error instanceof UnknownLoginResponseError || error instanceof ExpiredLoginError) {
                const continued = await continueSession(error instanceof ExpiredLoginError ? error.returnTo : '/');
                if (continued) return continued;
            }
            // Keycloak asks clients to sign in again right away; its session makes that instant.
            if (error instanceof ExpiredLoginError && !error.retried) {
                await AuthService.login({ returnTo: error.returnTo, retry: true });
                return null;
            }
            throw error;
        }
        const signedInUser = await fetchUserFromApi();
        if (!signedInUser) {
            AuthService.signOut();
            throw new Error('Signing in failed: the response holds no usable access token.');
        }
        AuthService.setCurrentUser(signedInUser);
        setUser(signedInUser);
        return { user: signedInUser, returnTo };
    }, [fetchUserFromApi]);

    const signOut = useCallback(() => {
        setUser(null);
        AuthService.logout();
    }, []);

    const handleRefreshToken = useCallback(async () => {
        try {
            return await refreshToken();
        } catch (error) {
            console.error('Token refresh failed:', error);
            try {
                AuthService.signOut();
                setUser(null);
            } catch {
                setUser(null);
            }
            throw error;
        }
    }, [refreshToken]);

    const refreshCurrentUser = useCallback(async (): Promise<User | null> => {
        const refreshedUser = await fetchUserFromApi();
        if (!refreshedUser) return null;
        AuthService.setCurrentUser(refreshedUser);
        setUser(refreshedUser);
        return refreshedUser;
    }, [fetchUserFromApi]);

    const value: AuthContextType = useMemo(() => ({
        user,
        isAuthenticated: !!user && AuthService.isAuthenticated(),
        isLoading,
        login,
        completeLogin,
        signOut,
        refreshToken: handleRefreshToken,
        refreshCurrentUser,
    }), [user, isLoading, login, completeLogin, signOut, handleRefreshToken, refreshCurrentUser]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
