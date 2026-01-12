import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Disc, Calendar as CalendarIcon } from 'lucide-react';
import { api } from '../services/api';
import { Link } from 'react-router-dom';

interface CalendarRelease {
  id: number;
  title: string;
  releaseDate: string;
  releaseType: string;
  status: string;
  coverUrl?: string;
  artistId: number;
  artistName: string;
}

export default function Calendar() {
  const [currentDate, setCurrentDate] = useState(new Date());

  // Calculate the start and end of the current month view
  const { startDate, endDate } = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    // Get first day of the month
    const firstDay = new Date(year, month, 1);
    // Get last day of the month
    const lastDay = new Date(year, month + 1, 0);

    // Extend to include full weeks (Sunday to Saturday)
    const start = new Date(firstDay);
    start.setDate(start.getDate() - start.getDay());

    const end = new Date(lastDay);
    end.setDate(end.getDate() + (6 - end.getDay()));

    return {
      startDate: start.toISOString().split('T')[0],
      endDate: end.toISOString().split('T')[0],
    };
  }, [currentDate]);

  const { data: releases = [] } = useQuery({
    queryKey: ['calendar', startDate, endDate],
    queryFn: () => api.getCalendar(startDate, endDate),
  });

  // Group releases by date
  const releasesByDate = useMemo(() => {
    const grouped: Record<string, CalendarRelease[]> = {};
    for (const release of releases) {
      const date = release.releaseDate;
      if (!grouped[date]) {
        grouped[date] = [];
      }
      grouped[date].push(release);
    }
    return grouped;
  }, [releases]);

  // Generate calendar grid
  const calendarDays = useMemo(() => {
    const days: Date[] = [];
    const start = new Date(startDate);
    const end = new Date(endDate);

    let current = new Date(start);
    while (current <= end) {
      days.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    return days;
  }, [startDate, endDate]);

  // Navigation handlers
  const goToPreviousMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
  };

  const goToNextMonth = () => {
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
  };

  const goToToday = () => {
    setCurrentDate(new Date());
  };

  // Format month name
  const monthName = currentDate.toLocaleString('default', { month: 'long', year: 'numeric' });

  // Check if a date is today
  const isToday = (date: Date) => {
    const today = new Date();
    return (
      date.getDate() === today.getDate() &&
      date.getMonth() === today.getMonth() &&
      date.getFullYear() === today.getFullYear()
    );
  };

  // Check if a date is in the current month
  const isCurrentMonth = (date: Date) => {
    return date.getMonth() === currentDate.getMonth();
  };

  // Get status color
  const getStatusColor = (status: string) => {
    switch (status) {
      case 'owned':
        return 'bg-green-500';
      case 'wanted':
        return 'bg-blue-500';
      case 'downloading':
        return 'bg-yellow-500';
      case 'ignored':
        return 'bg-gray-500';
      default:
        return 'bg-gray-400';
    }
  };

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <CalendarIcon className="w-8 h-8 text-primary-500" />
          <h1 className="text-2xl font-bold">Calendar</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={goToPreviousMonth}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={goToToday}
            className="px-4 py-2 bg-gray-800 hover:bg-gray-700 rounded-lg transition-colors text-sm"
          >
            Today
          </button>
          <button
            onClick={goToNextMonth}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
          <span className="ml-4 text-lg font-semibold min-w-[180px]">{monthName}</span>
        </div>
      </div>

      {/* Calendar Grid */}
      <div className="bg-card rounded-lg overflow-hidden">
        {/* Week day headers */}
        <div className="grid grid-cols-7 border-b border-gray-800">
          {weekDays.map((day) => (
            <div key={day} className="p-3 text-center text-sm font-medium text-gray-400">
              {day}
            </div>
          ))}
        </div>

        {/* Calendar days */}
        <div className="grid grid-cols-7">
          {calendarDays.map((date) => {
            const dateStr = date.toISOString().split('T')[0];
            const dayReleases = releasesByDate[dateStr] || [];
            const isTodayDate = isToday(date);
            const isInMonth = isCurrentMonth(date);

            return (
              <div
                key={dateStr}
                className={`min-h-[120px] border-b border-r border-gray-800 p-2 ${
                  !isInMonth ? 'bg-gray-900/50' : ''
                } ${isTodayDate ? 'bg-primary-900/20' : ''}`}
              >
                <div
                  className={`text-sm mb-2 ${
                    isTodayDate
                      ? 'text-primary-400 font-bold'
                      : isInMonth
                      ? 'text-gray-300'
                      : 'text-gray-600'
                  }`}
                >
                  {date.getDate()}
                </div>
                <div className="space-y-1">
                  {dayReleases.slice(0, 3).map((release) => (
                    <Link
                      key={release.id}
                      to={`/artists/${release.artistId}`}
                      className={`block p-1.5 rounded text-xs truncate hover:opacity-80 transition-opacity ${getStatusColor(
                        release.status
                      )}`}
                      title={`${release.artistName} - ${release.title}`}
                    >
                      <span className="font-medium">{release.title}</span>
                    </Link>
                  ))}
                  {dayReleases.length > 3 && (
                    <div className="text-xs text-gray-500 pl-1">
                      +{dayReleases.length - 3} more
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Upcoming Releases Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming */}
        <div className="bg-card rounded-lg p-4">
          <h2 className="text-lg font-semibold mb-4">Upcoming Releases</h2>
          <UpcomingReleasesList />
        </div>

        {/* Recent */}
        <div className="bg-card rounded-lg p-4">
          <h2 className="text-lg font-semibold mb-4">Recent Releases</h2>
          <RecentReleasesList />
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-6 text-sm text-gray-400">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-green-500"></div>
          <span>Owned</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-blue-500"></div>
          <span>Wanted</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-yellow-500"></div>
          <span>Downloading</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded bg-gray-500"></div>
          <span>Ignored</span>
        </div>
      </div>
    </div>
  );
}

function UpcomingReleasesList() {
  const { data: releases = [], isLoading } = useQuery({
    queryKey: ['calendar', 'upcoming'],
    queryFn: () => api.getUpcomingReleases(),
  });

  if (isLoading) {
    return <div className="text-gray-400">Loading...</div>;
  }

  if (releases.length === 0) {
    return <div className="text-gray-400">No upcoming releases</div>;
  }

  return (
    <div className="space-y-3 max-h-[300px] overflow-y-auto">
      {releases.map((release: CalendarRelease) => (
        <ReleaseListItem key={release.id} release={release} />
      ))}
    </div>
  );
}

function RecentReleasesList() {
  const { data: releases = [], isLoading } = useQuery({
    queryKey: ['calendar', 'recent'],
    queryFn: () => api.getRecentReleases(),
  });

  if (isLoading) {
    return <div className="text-gray-400">Loading...</div>;
  }

  if (releases.length === 0) {
    return <div className="text-gray-400">No recent releases</div>;
  }

  return (
    <div className="space-y-3 max-h-[300px] overflow-y-auto">
      {releases.map((release: CalendarRelease) => (
        <ReleaseListItem key={release.id} release={release} />
      ))}
    </div>
  );
}

function ReleaseListItem({ release }: { release: CalendarRelease }) {
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'owned':
        return <span className="text-xs px-2 py-0.5 rounded bg-green-600">Owned</span>;
      case 'wanted':
        return <span className="text-xs px-2 py-0.5 rounded bg-blue-600">Wanted</span>;
      case 'downloading':
        return <span className="text-xs px-2 py-0.5 rounded bg-yellow-600">Downloading</span>;
      default:
        return null;
    }
  };

  return (
    <Link
      to={`/artists/${release.artistId}`}
      className="flex items-center gap-3 p-2 rounded-lg hover:bg-gray-800 transition-colors"
    >
      <div className="w-10 h-10 bg-gray-700 rounded flex-shrink-0 overflow-hidden">
        {release.coverUrl ? (
          <img
            src={release.coverUrl}
            alt={release.title}
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : (
          <Disc className="w-full h-full p-2 text-gray-500" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className="font-medium text-sm truncate">{release.title}</p>
        <p className="text-xs text-gray-400 truncate">{release.artistName}</p>
      </div>
      <div className="flex flex-col items-end gap-1">
        <span className="text-xs text-gray-500">
          {new Date(release.releaseDate).toLocaleDateString()}
        </span>
        {getStatusBadge(release.status)}
      </div>
    </Link>
  );
}
