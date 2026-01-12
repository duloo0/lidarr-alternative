import { Routes, Route } from 'react-router-dom';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import Artists from './pages/Artists';
import ArtistDetail from './pages/ArtistDetail';
import AddArtist from './pages/AddArtist';
import Wanted from './pages/Wanted';
import Calendar from './pages/Calendar';
import Import from './pages/Import';
import Discover from './pages/Discover';
import Activity from './pages/Activity';
import Settings from './pages/Settings';

function App() {
  return (
    <Routes>
      <Route path="/" element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="artists" element={<Artists />} />
        <Route path="artists/:id" element={<ArtistDetail />} />
        <Route path="add" element={<AddArtist />} />
        <Route path="wanted" element={<Wanted />} />
        <Route path="calendar" element={<Calendar />} />
        <Route path="import" element={<Import />} />
        <Route path="discover" element={<Discover />} />
        <Route path="activity" element={<Activity />} />
        <Route path="settings" element={<Settings />} />
      </Route>
    </Routes>
  );
}

export default App;
