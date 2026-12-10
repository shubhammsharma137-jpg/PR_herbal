import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from './api';
import { Login } from './pages/Login';
import { Shell } from './Shell';

export function App() {
  const client = useQueryClient();
  const state = useQuery({ queryKey: ['state'], queryFn: api.state, retry: false, refetchOnWindowFocus: true });
  const refresh = () => client.invalidateQueries({ queryKey: ['state'] });

  if (state.isPending) return <p className="loading">Loading workspace…</p>;
  if (state.error) {
    const err = state.error as ApiError;
    if (err.status === 401) return <Login onSignedIn={refresh} />;
    return (
      <section className="panel sign">
        <h1>Workspace unavailable</h1><p>{err.message}</p>
        <button type="button" onClick={refresh}>Try again</button>
      </section>
    );
  }
  return <Shell state={state.data} refresh={refresh} onSignedOut={() => client.resetQueries({ queryKey: ['state'] })} />;
}
