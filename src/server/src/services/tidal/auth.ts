import crypto from 'crypto';
import axios from 'axios';
import { db } from '../../db/index.js';
import { tidalAuth } from '../../db/schema.js';
import { eq } from 'drizzle-orm';
import { TIDAL_API } from './constants.js';

interface OAuthTokenData {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

interface SessionInfo {
  sessionId: string;
  userId: string;
  countryCode: string;
}

class TidalAuthService {
  private clientUniqueKey: string = '';
  private codeVerifier: string = '';
  private codeChallenge: string = '';

  constructor() {
    this.regenerateCodes();
  }

  /**
   * Regenerate PKCE codes for a new auth flow
   */
  regenerateCodes(): void {
    // Generate random client unique key
    const randomBytes = crypto.randomBytes(8);
    this.clientUniqueKey = randomBytes.readBigUInt64LE().toString(16);

    // Generate code verifier (32 random bytes, base64url encoded)
    this.codeVerifier = this.toBase64UrlEncoded(crypto.randomBytes(32));

    // Generate code challenge (SHA256 of verifier, base64url encoded)
    const hash = crypto.createHash('sha256').update(this.codeVerifier).digest();
    this.codeChallenge = this.toBase64UrlEncoded(hash);
  }

  /**
   * Get the PKCE login URL for user authentication
   */
  getLoginUrl(): string {
    const params = new URLSearchParams({
      response_type: 'code',
      redirect_uri: TIDAL_API.PKCE_REDIRECT_URI,
      client_id: TIDAL_API.CLIENT_ID_PKCE,
      lang: 'EN',
      appMode: 'android',
      client_unique_key: this.clientUniqueKey,
      code_challenge: this.codeChallenge,
      code_challenge_method: 'S256',
      restrict_signup: 'true',
    });

    return `${TIDAL_API.PKCE_AUTH}?${params.toString()}`;
  }

  /**
   * Exchange authorization code from redirect URL for tokens
   */
  async exchangeCodeForTokens(redirectUrl: string): Promise<boolean> {
    try {
      // Extract code from URL
      const url = new URL(redirectUrl);
      const code = url.searchParams.get('code');

      if (!code) {
        throw new Error('Authorization code not found in redirect URL');
      }

      // Exchange code for tokens
      const response = await axios.post(
        TIDAL_API.OAUTH2_TOKEN,
        new URLSearchParams({
          code,
          client_id: TIDAL_API.CLIENT_ID_PKCE,
          grant_type: 'authorization_code',
          redirect_uri: TIDAL_API.PKCE_REDIRECT_URI,
          scope: 'r_usr+w_usr+w_sub',
          code_verifier: this.codeVerifier,
          client_unique_key: this.clientUniqueKey,
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      const tokenData: OAuthTokenData = response.data;

      // Get session info
      const sessionInfo = await this.getSessionInfo(tokenData.access_token, tokenData.token_type);

      // Calculate expiry time
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

      // Store in database (delete existing first)
      await db.delete(tidalAuth);
      await db.insert(tidalAuth).values({
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        tokenType: tokenData.token_type,
        expiresAt,
        sessionId: sessionInfo.sessionId,
        countryCode: sessionInfo.countryCode,
        userId: sessionInfo.userId,
        isPkce: true,
      });

      // Regenerate codes for next auth flow
      this.regenerateCodes();

      return true;
    } catch (error) {
      console.error('Failed to exchange code for tokens:', error);
      throw error;
    }
  }

  /**
   * Get session info from Tidal API
   */
  private async getSessionInfo(accessToken: string, tokenType: string): Promise<SessionInfo> {
    const response = await axios.get(`${TIDAL_API.API_V1}/sessions`, {
      headers: {
        Authorization: `${tokenType} ${accessToken}`,
      },
    });

    return {
      sessionId: response.data.sessionId,
      userId: response.data.userId?.toString() || '',
      countryCode: response.data.countryCode || 'US',
    };
  }

  /**
   * Refresh the access token using refresh token
   */
  async refreshTokens(): Promise<boolean> {
    const auth = await this.getStoredAuth();
    if (!auth?.refreshToken) {
      return false;
    }

    try {
      const response = await axios.post(
        TIDAL_API.OAUTH2_TOKEN,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: auth.refreshToken,
          client_id: TIDAL_API.CLIENT_ID_PKCE,
          client_secret: TIDAL_API.CLIENT_SECRET_PKCE,
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      const tokenData: OAuthTokenData = response.data;
      const expiresAt = new Date(Date.now() + tokenData.expires_in * 1000);

      // Update stored auth
      await db
        .update(tidalAuth)
        .set({
          accessToken: tokenData.access_token,
          refreshToken: tokenData.refresh_token,
          tokenType: tokenData.token_type,
          expiresAt,
          updatedAt: new Date(),
        })
        .where(eq(tidalAuth.id, auth.id));

      return true;
    } catch (error) {
      console.error('Failed to refresh token:', error);
      return false;
    }
  }

  /**
   * Get stored authentication data
   */
  async getStoredAuth() {
    const [auth] = await db.select().from(tidalAuth).limit(1);
    return auth || null;
  }

  /**
   * Check if user is authenticated and token is valid
   */
  async isAuthenticated(): Promise<boolean> {
    const auth = await this.getStoredAuth();
    if (!auth?.accessToken) {
      return false;
    }

    // Check if token is expired
    if (auth.expiresAt && new Date(auth.expiresAt) < new Date()) {
      // Try to refresh
      return await this.refreshTokens();
    }

    return true;
  }

  /**
   * Get valid access token (refreshes if needed)
   */
  async getAccessToken(): Promise<{ token: string; tokenType: string; countryCode: string; sessionId: string } | null> {
    const auth = await this.getStoredAuth();
    if (!auth?.accessToken) {
      return null;
    }

    // Check if token is expired or about to expire (within 5 minutes)
    const fiveMinutesFromNow = new Date(Date.now() + 5 * 60 * 1000);
    if (auth.expiresAt && new Date(auth.expiresAt) < fiveMinutesFromNow) {
      const refreshed = await this.refreshTokens();
      if (!refreshed) {
        return null;
      }
      // Get updated auth
      const updatedAuth = await this.getStoredAuth();
      if (!updatedAuth?.accessToken) {
        return null;
      }
      return {
        token: updatedAuth.accessToken,
        tokenType: updatedAuth.tokenType || 'Bearer',
        countryCode: updatedAuth.countryCode || 'US',
        sessionId: updatedAuth.sessionId || '',
      };
    }

    return {
      token: auth.accessToken,
      tokenType: auth.tokenType || 'Bearer',
      countryCode: auth.countryCode || 'US',
      sessionId: auth.sessionId || '',
    };
  }

  /**
   * Logout - clear stored auth
   */
  async logout(): Promise<void> {
    await db.delete(tidalAuth);
  }

  /**
   * Get auth status for API response
   */
  async getStatus() {
    const auth = await this.getStoredAuth();
    const isAuth = await this.isAuthenticated();

    return {
      authenticated: isAuth,
      userId: auth?.userId || null,
      countryCode: auth?.countryCode || null,
      expiresAt: auth?.expiresAt || null,
    };
  }

  private toBase64UrlEncoded(data: Buffer): string {
    return data.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
}

export const tidalAuthService = new TidalAuthService();
