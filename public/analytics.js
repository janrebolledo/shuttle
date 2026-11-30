const period = document.querySelector('#period');
const message = document.querySelector('#message');
const report = document.querySelector('#report');
const refresh = document.querySelector('#refresh');
const formatCount = new Intl.NumberFormat();

function formatDwell(milliseconds) {
  if (!milliseconds) return '—';
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  if (minutes < 60) return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

async function loadAnalytics() {
  message.textContent = 'Loading…';
  refresh.disabled = true;
  try {
    const response = await fetch(`/api/analytics/summary?days=${period.value}`, {
      cache: 'no-store',
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not load analytics.');

    const values = {
      visits: data.totals.visits,
      unique: data.totals.uniqueVisitors,
      sessions: data.totals.sessions,
      dwell: formatDwell(data.totals.avgDwellMs),
      rides: data.totals.rides,
      'rides-ended': data.totals.ridesEnded,
      'ride-duration': formatDwell(data.totals.avgRideMs),
      sharing: data.totals.sharingStarts,
      alerts: data.totals.alerts,
      'to-current': data.directions.toCurrent,
      'to-ssb': data.directions.toSsb,
    };
    for (const [id, value] of Object.entries(values)) {
      document.getElementById(id).textContent = typeof value === 'number' ? formatCount.format(value) : value;
    }
    const daily = document.querySelector('#daily');
    daily.replaceChildren(...data.daily.slice().reverse().map((item) => {
      const row = document.createElement('tr');
      for (const value of [item.day, formatCount.format(item.visits), formatCount.format(item.uniqueVisitors), formatCount.format(item.rides)]) {
        const cell = document.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      return row;
    }));
    const updated = new Date(data.generatedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    document.querySelector('#updated').textContent = `Updated ${updated} · data retained for 90 days`;
    report.hidden = false;
    message.textContent = '';
  } catch (error) {
    report.hidden = true;
    message.textContent = error instanceof Error && error.message === 'Unauthorized'
      ? 'That token was not accepted.'
      : error instanceof Error ? error.message : 'Could not load analytics.';
  } finally {
    refresh.disabled = false;
  }
}

refresh.addEventListener('click', () => void loadAnalytics());
period.addEventListener('change', () => void loadAnalytics());
void loadAnalytics();
