import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LogIn, LogOut, CheckCircle, XCircle, Loader2 } from 'lucide-react';
import { api } from '../services/api';

export default function TidalSettings() {
  const queryClient = useQueryClient();
  const [redirectUrl, setRedirectUrl] = useState('');
  const [showCallbackInput, setShowCallbackInput] = useState(false);

  const { data: authStatus, isLoading } = useQuery({
    queryKey: ['tidal-auth-status'],
    queryFn: api.getTidalAuthStatus,
  });

  const getAuthUrlMutation = useMutation({
    mutationFn: api.getTidalAuthUrl,
    onSuccess: (data) => {
      // Open Tidal login in new window
      window.open(data.url, '_blank', 'width=600,height=800');
      setShowCallbackInput(true);
    },
  });

  const submitCallbackMutation = useMutation({
    mutationFn: api.submitTidalCallback,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tidal-auth-status'] });
      setRedirectUrl('');
      setShowCallbackInput(false);
    },
  });

  const logoutMutation = useMutation({
    mutationFn: api.tidalLogout,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tidal-auth-status'] });
    },
  });

  const handleLogin = () => {
    getAuthUrlMutation.mutate();
  };

  const handleSubmitCallback = () => {
    if (redirectUrl.trim()) {
      submitCallbackMutation.mutate(redirectUrl.trim());
    }
  };

  const handleLogout = () => {
    logoutMutation.mutate();
  };

  if (isLoading) {
    return (
      <div className="card p-6">
        <div className="flex items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span>Loading Tidal status...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="card p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Tidal Integration</h3>
        <div className="flex items-center gap-2">
          {authStatus?.authenticated ? (
            <span className="flex items-center gap-1 text-green-400 text-sm">
              <CheckCircle className="w-4 h-4" />
              Connected
            </span>
          ) : (
            <span className="flex items-center gap-1 text-gray-400 text-sm">
              <XCircle className="w-4 h-4" />
              Not connected
            </span>
          )}
        </div>
      </div>

      {authStatus?.authenticated ? (
        <div className="space-y-4">
          <div className="bg-gray-800 rounded-lg p-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-gray-400">User ID:</span>
                <span className="ml-2">{authStatus.userId || 'N/A'}</span>
              </div>
              <div>
                <span className="text-gray-400">Country:</span>
                <span className="ml-2">{authStatus.countryCode || 'N/A'}</span>
              </div>
            </div>
          </div>

          <p className="text-sm text-gray-400">
            Your Tidal account is connected. You can now search and download music from Tidal.
          </p>

          <button
            onClick={handleLogout}
            disabled={logoutMutation.isPending}
            className="btn btn-secondary flex items-center gap-2"
          >
            {logoutMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <LogOut className="w-4 h-4" />
            )}
            Disconnect
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-gray-400">
            Connect your Tidal account to search and download music. You'll need a Tidal subscription.
          </p>

          {!showCallbackInput ? (
            <button
              onClick={handleLogin}
              disabled={getAuthUrlMutation.isPending}
              className="btn btn-primary flex items-center gap-2"
            >
              {getAuthUrlMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <ExternalLink className="w-4 h-4" />
                </>
              )}
              Login with Tidal
            </button>
          ) : (
            <div className="space-y-3">
              <div className="bg-gray-800 rounded-lg p-4 text-sm">
                <p className="font-medium mb-2">Complete the login:</p>
                <ol className="list-decimal list-inside space-y-1 text-gray-400">
                  <li>Log in to Tidal in the popup window</li>
                  <li>After successful login, copy the full URL from the browser</li>
                  <li>Paste the URL below and click "Complete Login"</li>
                </ol>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={redirectUrl}
                  onChange={(e) => setRedirectUrl(e.target.value)}
                  placeholder="Paste redirect URL here..."
                  className="input flex-1"
                />
                <button
                  onClick={handleSubmitCallback}
                  disabled={!redirectUrl.trim() || submitCallbackMutation.isPending}
                  className="btn btn-primary"
                >
                  {submitCallbackMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    'Complete Login'
                  )}
                </button>
              </div>

              {submitCallbackMutation.isError && (
                <p className="text-red-400 text-sm">
                  {submitCallbackMutation.error instanceof Error
                    ? submitCallbackMutation.error.message
                    : 'Login failed'}
                </p>
              )}

              <button
                onClick={() => {
                  setShowCallbackInput(false);
                  setRedirectUrl('');
                }}
                className="btn btn-ghost text-sm"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
