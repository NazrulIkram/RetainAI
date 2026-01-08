import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleGenAI } from '@google/genai';
import { 
  BarChart, 
  PieChart, 
  Activity, 
  Users, 
  Clock, 
  MapPin, 
  Briefcase, 
  AlertTriangle, 
  MessageSquare, 
  Send,
  Loader2,
  CheckCircle2,
  Frown,
  Meh,
  Smile,
  Laugh,
  Filter,
  X
} from 'lucide-react';

// #region agent log helper
const DEBUG_ENDPOINT = 'http://127.0.0.1:7242/ingest/327eda19-22e1-4c58-8871-c757e5007e6f';
const DEBUG_SESSION = 'debug-session';
const DEBUG_RUN = 'run1';
const dbg = (hypothesisId: string, location: string, message: string, data: Record<string, unknown> = {}) => {
  try {
    fetch(DEBUG_ENDPOINT, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: DEBUG_SESSION,
        runId: DEBUG_RUN,
        hypothesisId,
        location,
        message,
        data,
        timestamp: Date.now()
      })
    }).catch(() => {});
  } catch {}
};
// #endregion

// Plotly will be available globally from CDN
declare global {
  interface Window {
    Plotly: any;
  }
}

// #region agent log
dbg('H0', 'module:init', 'index.tsx loaded');
// #endregion

// Simple Plotly React component wrapper
const PlotlyChart = ({ data, layout, config, style }: any) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [plotlyReady, setPlotlyReady] = useState(false);

  useEffect(() => {
    // Wait for Plotly to be available
    const checkPlotly = setInterval(() => {
      if (window.Plotly) {
        dbg('H1', 'PlotlyChart:check', 'Plotly available');
        setPlotlyReady(true);
        clearInterval(checkPlotly);
      }
    }, 100);

    return () => clearInterval(checkPlotly);
  }, []);

  useEffect(() => {
    if (containerRef.current && window.Plotly && plotlyReady) {
      dbg('H1', 'PlotlyChart:newPlot', 'render chart', { hasData: !!data, hasLayout: !!layout });
      window.Plotly.newPlot(containerRef.current, data, layout, config || { displayModeBar: false, responsive: true });
    }
    return () => {
      if (containerRef.current) {
        window.Plotly?.purge(containerRef.current);
      }
    };
  }, [data, layout, config, plotlyReady]);

  if (!plotlyReady) {
    return <div style={style || { width: '100%', height: '300px' }} className="flex items-center justify-center text-gray-500">Loading chart...</div>;
  }

  return <div ref={containerRef} style={style || { width: '100%' }} />;
};


// --- Configuration & Constants ---
const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;
console.log('API_KEY loaded:', API_KEY ? 'YES (hidden)' : 'NO - undefined');
// Initialize AI only if API key exists, otherwise create a safe fallback
let ai: any = null;
try {
  if (API_KEY) {
    ai = new GoogleGenAI({ apiKey: API_KEY });
  }
} catch (err) {
  console.warn('GoogleGenAI initialization failed:', err);
}

// Context from the "Notebook"
const NOTEBOOK_CONTEXT = `
Key Findings from DSP_05.ipynb (HR Attrition Analysis):
1. **OverTime is the #1 Driver**: Employees working overtime have a significantly higher attrition rate (>30%) compared to those who don't (~10%).
2. **Role Risk**: "Sales Representative" and "Laboratory Technician" roles have the highest turnover rates, often exceeding 40%.
3. **Age Factor**: Younger employees (under 30) are at higher risk.
4. **Income**: Lower monthly income correlates strongly with attrition.
5. **Commute**: DistanceFromHome > 20km sees a spike in attrition.
6. **Job Satisfaction**: Levels 1 & 2 are high risk zones.
`;

// --- CSV Data Loader ---
const parseCSV = (text: string) => {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];
  
  // Parse header
  const headers = lines[0].split(',').map(h => h.trim());
  const data = [];
  
  // Simple CSV parser (handles basic cases)
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    
    // Split by comma, but handle quoted values
    const values: string[] = [];
    let current = '';
    let inQuotes = false;
    
    for (let j = 0; j < line.length; j++) {
      const char = line[j];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        values.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
    values.push(current.trim()); // Last value
    
    const row: any = {};
    headers.forEach((header, idx) => {
      const value = values[idx]?.replace(/^"|"$/g, '') || '';
      // Try to parse numbers
      const numValue = Number(value);
      if (value && !isNaN(numValue) && value !== '') {
        row[header] = numValue;
      } else {
        row[header] = value;
      }
    });
    data.push(row);
  }
  return data;
};

// Raw data will be loaded from CSV
let RAW_DATA: any[] = [];

// --- Components ---

interface MetricCardProps {
  title: string;
  value: string | number;
  delta?: string;
  subtext?: string;
  icon?: React.ElementType;
}

const MetricCard = ({ title, value, delta, subtext, icon: Icon }: MetricCardProps) => (
  <div className="bg-[#262730] border border-[#464e5f] p-4 rounded-xl flex flex-col justify-between h-full">
    <div className="flex justify-between items-start mb-2">
      <h3 className="text-gray-400 text-sm font-medium">{title}</h3>
      {Icon && <Icon className="text-gray-500 w-4 h-4" />}
    </div>
    <div>
      <div className="text-2xl font-bold text-white">{value}</div>
      {delta && (
        <div className={`text-xs mt-1 font-medium ${delta.includes('-') ? 'text-red-400' : 'text-green-400'}`}>
          {delta} <span className="text-gray-500 font-normal">{subtext}</span>
        </div>
      )}
    </div>
  </div>
);

// Simple CSS Bar Chart
const SimpleBarChart = ({ data, highlightKeys = [], color = "bg-blue-500" }) => {
  if (!data || data.length === 0) {
    return <div className="text-gray-500 text-sm">No data available</div>;
  }
  const maxVal = Math.max(...data.map(d => d.value));
  return (
    <div className="space-y-3 w-full">
      {data.map((item, idx) => {
        const isHighlight = highlightKeys.includes(item.label);
        const barColor = isHighlight ? "bg-red-500" : color;
        return (
          <div key={idx} className="flex items-center text-xs">
            <div className="w-32 truncate text-gray-300 mr-2 text-right">{item.label}</div>
            <div className="flex-1 h-4 bg-[#0e1117] rounded-full overflow-hidden relative">
              <div 
                className={`h-full rounded-full ${barColor} transition-all duration-500`} 
                style={{ width: `${(item.value / maxVal) * 100}%` }}
              ></div>
            </div>
            <div className="w-12 text-right text-gray-400 ml-2">{item.value}%</div>
          </div>
        );
      })}
    </div>
  );
};

// --- Tab 1: Dashboard ---
const DashboardTab = () => {
  const [rawData, setRawData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedJobRoles, setSelectedJobRoles] = useState<string[]>([]); // Empty = All
  const [filterOverTime, setFilterOverTime] = useState('All');

  // Load CSV data on mount
  useEffect(() => {
    dbg('H2', 'DashboardTab:mount', 'mount');
    console.log('Starting to fetch CSV from /WA_Fn-UseC_-HR-Employee-Attrition.csv');
    fetch('/WA_Fn-UseC_-HR-Employee-Attrition.csv')
      .then(res => {
        console.log('CSV response status:', res.status, res.statusText);
        if (!res.ok) {
          dbg('H2', 'DashboardTab:fetch', 'CSV fetch failed', { status: res.status });
          throw new Error(`Failed to load CSV: ${res.status} ${res.statusText}`);
        }
        return res.text();
      })
      .then(text => {
        console.log('CSV text length:', text.length, 'First 100 chars:', text.substring(0, 100));
        const data = parseCSV(text);
        console.log('Parsed rows:', data.length);
        setRawData(data);
        RAW_DATA = data;
        dbg('H2', 'DashboardTab:fetchSuccess', 'CSV loaded', { rows: data.length });
        setLoading(false);
      })
      .catch(err => {
        console.error('Error loading CSV:', err);
        dbg('H2', 'DashboardTab:fetchError', 'CSV load error', { message: String(err) });
        // Fallback to empty data but still show UI
        setRawData([]);
        setLoading(false);
      });
  }, []);

  // Get unique values for filters
  const uniqueJobRoles = useMemo(() => {
    const roles = [...new Set(rawData.map(d => d.JobRole).filter(Boolean))];
    return roles.sort();
  }, [rawData]);

  // Create df_filtered - apply all filters
  const df_filtered = useMemo(() => {
    let filtered = [...rawData];
    
    // Job Role filter
    if (selectedJobRoles.length > 0) {
      filtered = filtered.filter(d => selectedJobRoles.includes(d.JobRole));
    }
    
    // OverTime filter
    if (filterOverTime !== 'All') {
      filtered = filtered.filter(d => d.OverTime === filterOverTime);
    }
    
    dbg('H3', 'DashboardTab:filter', 'filter applied', { rows: filtered.length, roles: selectedJobRoles.length, ot: filterOverTime });
    return filtered;
  }, [rawData, selectedJobRoles, filterOverTime]);

  // Calculate metrics from df_filtered
  const metrics = useMemo(() => {
    const total = df_filtered.length;
    const leavers = df_filtered.filter(d => d.Attrition === 'Yes');
    const rate = total === 0 ? 0 : (leavers.length / total) * 100;
    
    const avgAgeLeavers = leavers.length ? leavers.reduce((a, b) => a + (b.Age || 0), 0) / leavers.length : 0;
    const avgCommuteLeavers = leavers.length ? leavers.reduce((a, b) => a + (b.DistanceFromHome || 0), 0) / leavers.length : 0;

    return {
      headcount: total,
      attritionRate: rate.toFixed(1),
      avgAge: avgAgeLeavers.toFixed(1),
      avgCommute: avgCommuteLeavers.toFixed(1)
    };
  }, [df_filtered]);

  // Dynamic title
  const dashboardTitle = useMemo(() => {
    return 'Attrition Overview';
  }, []);

  // Toggle functions for multi-select
  const toggleJobRole = (role: string) => {
    setSelectedJobRoles(prev => 
      prev.includes(role) 
        ? prev.filter(r => r !== role)
        : [...prev, role]
    );
  };

  // Prepare chart data from df_filtered
  // Chart 1: Attrition counts by Department (Grouped Bar Chart)
  const deptAttritionData = useMemo(() => {
    const groups: Record<string, { stayers: number; leavers: number }> = {};
    df_filtered.forEach(d => {
      const dept = d.Department || 'Unknown';
      if (!groups[dept]) groups[dept] = { stayers: 0, leavers: 0 };
      if (d.Attrition === 'Yes') {
        groups[dept].leavers++;
      } else {
        groups[dept].stayers++;
      }
    });
    const departments = Object.keys(groups).sort();
    return {
      departments,
      stayers: departments.map(d => groups[d].stayers),
      leavers: departments.map(d => groups[d].leavers)
    };
  }, [df_filtered]);

  // Chart 2: Attrition % by JobRole (Horizontal bar with risk color coding)
  const roleAttritionData = useMemo(() => {
    const groups: Record<string, { total: number; leavers: number }> = {};
    df_filtered.forEach(d => {
      const role = d.JobRole || 'Unknown';
      if (!groups[role]) groups[role] = { total: 0, leavers: 0 };
      groups[role].total++;
      if (d.Attrition === 'Yes') groups[role].leavers++;
    });
    return Object.entries(groups)
      .map(([role, stats]) => ({
        role,
        rate: stats.total > 0 ? (stats.leavers / stats.total) * 100 : 0,
        count: stats.leavers,
        total: stats.total
      }))
      .sort((a, b) => b.rate - a.rate);
  }, [df_filtered]);

  // Chart 3: Histogram of DistanceFromHome vs Attrition
  const commuteHistogramData = useMemo(() => {
    const leavers = df_filtered.filter(d => d.Attrition === 'Yes').map(d => d.DistanceFromHome || 0);
    const stayers = df_filtered.filter(d => d.Attrition === 'No').map(d => d.DistanceFromHome || 0);
    return { leavers, stayers };
  }, [df_filtered]);

  // Chart 3.5: Age vs. Attrition Trend (Line Chart)
  const ageAttritionData = useMemo(() => {
    const groups: Record<number, { total: number; leavers: number }> = {};
    df_filtered.forEach(d => {
      const age = d.Age || 0;
      if (!groups[age]) groups[age] = { total: 0, leavers: 0 };
      groups[age].total++;
      if (d.Attrition === 'Yes') groups[age].leavers++;
    });
    
    // Convert to sorted array with calculated rates
    const ages = Object.keys(groups)
      .map(a => parseInt(a))
      .sort((a, b) => a - b);
    
    return {
      ages,
      rates: ages.map(age => {
        const stats = groups[age];
        return stats.total > 0 ? (stats.leavers / stats.total) * 100 : 0;
      }),
      counts: ages.map(age => groups[age].leavers)
    };
  }, [df_filtered]);

  // Chart 4: Box plot of MonthlyIncome by Attrition
  const incomeBoxData = useMemo(() => {
    const leavers = df_filtered.filter(d => d.Attrition === 'Yes').map(d => d.MonthlyIncome || 0);
    const stayers = df_filtered.filter(d => d.Attrition === 'No').map(d => d.MonthlyIncome || 0);
    return { leavers, stayers };
  }, [df_filtered]);

  // Donut chart: Attrition by OverTime
  const overtimeDonutData = useMemo(() => {
    const groups: Record<string, { total: number; leavers: number }> = {};
    df_filtered.forEach(d => {
      const ot = d.OverTime || 'Unknown';
      if (!groups[ot]) groups[ot] = { total: 0, leavers: 0 };
      groups[ot].total++;
      if (d.Attrition === 'Yes') groups[ot].leavers++;
    });
    return Object.entries(groups).map(([ot, stats]) => ({
      label: ot,
      value: stats.leavers,
      total: stats.total,
      rate: stats.total > 0 ? (stats.leavers / stats.total) * 100 : 0
    }));
  }, [df_filtered]);

  // Bar chart: Attrition by BusinessTravel (Grouped Bar Chart)
  const travelBarData = useMemo(() => {
    const groups: Record<string, { stayers: number; leavers: number }> = {};
    df_filtered.forEach(d => {
      const travel = d.BusinessTravel || 'Unknown';
      if (!groups[travel]) groups[travel] = { stayers: 0, leavers: 0 };
      if (d.Attrition === 'Yes') {
        groups[travel].leavers++;
      } else {
        groups[travel].stayers++;
      }
    });
    const categories = Object.keys(groups).sort();
    return {
      categories: categories.map(c => c.replace('_', ' ')),
      stayers: categories.map(c => groups[c].stayers),
      leavers: categories.map(c => groups[c].leavers)
    };
  }, [df_filtered]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-gray-500" />
        <span className="ml-3 text-gray-400">Loading data...</span>
      </div>
    );
  }

  const plotlyLayout = {
    paper_bgcolor: '#262730',
    plot_bgcolor: '#262730',
    font: { color: '#fafafa', size: 12 },
    margin: { l: 50, r: 20, t: 20, b: 50 },
    showlegend: true,
    legend: { font: { color: '#fafafa' } }
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Dynamic Header */}
      <div className="bg-[#262730] p-4 rounded-lg border border-[#464e5f]">
        <h2 className="text-xl font-semibold text-white">{dashboardTitle}</h2>
      </div>

      {/* Sidebar Filters */}
      <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f] space-y-4">
        <div className="flex items-center gap-2 mb-3">
          <Filter className="w-4 h-4 text-gray-400" />
          <h3 className="text-white font-medium">Filters</h3>
        </div>

        {/* Job Role Multi-select */}
        <div>
          <label className="block text-sm text-gray-400 mb-2">Job Role</label>
          <div className="flex flex-wrap gap-2">
            {uniqueJobRoles.map(role => {
              const isSelected = selectedJobRoles.includes(role);
              return (
                <button
                  key={role}
                  onClick={() => toggleJobRole(role)}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors flex items-center gap-2 ${
                    isSelected
                      ? 'bg-blue-600 text-white'
                      : 'bg-[#0e1117] text-gray-400 hover:text-white border border-gray-700'
                  }`}
                >
                  {role}
                  {isSelected && <X className="w-3 h-3" />}
                </button>
              );
            })}
            {selectedJobRoles.length > 0 && (
              <button
                onClick={() => setSelectedJobRoles([])}
                className="px-3 py-1.5 rounded-md text-sm font-medium bg-red-600/20 text-red-400 hover:bg-red-600/30 border border-red-600/50"
              >
                Clear All
              </button>
            )}
          </div>
        </div>

        {/* OverTime Radio Button */}
        <div>
          <label className="block text-sm text-gray-400 mb-2">OverTime</label>
          <div className="flex bg-[#0e1117] rounded-lg p-1 w-fit">
            {['All', 'Yes', 'No'].map(opt => (
              <button
                key={opt}
                onClick={() => setFilterOverTime(opt)}
                className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
                  filterOverTime === opt 
                    ? 'bg-blue-600 text-white' 
                    : 'text-gray-400 hover:text-white'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Row 1: Dynamic KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Headcount" value={metrics.headcount} icon={Users} />
        <MetricCard 
          title="Attrition Rate" 
          value={`${metrics.attritionRate}%`} 
          delta={parseFloat(metrics.attritionRate) > 15 ? "- Critical" : "+ Stable"} 
          icon={Activity}
        />
        <MetricCard 
          title="Avg. Age" 
          value={`${metrics.avgAge} years`} 
          subtext="of Leavers"
          icon={Clock} 
        />
        <MetricCard 
          title="Avg. Commute" 
          value={`${metrics.avgCommute} km`} 
          subtext="of Leavers"
          icon={MapPin} 
        />
      </div>

      {/* Row 2: Department & Job Role Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 1: Grouped Bar chart of Attrition by Department */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Attrition by Department</h3>
          <PlotlyChart
            data={[
              {
                x: deptAttritionData.departments,
                y: deptAttritionData.stayers,
                type: 'bar',
                name: 'Stayers',
                marker: { color: '#10b981' },
                hovertemplate: '<b>%{x}</b><br>Stayers: %{y}<extra></extra>'
              },
              {
                x: deptAttritionData.departments,
                y: deptAttritionData.leavers,
                type: 'bar',
                name: 'Leavers',
                marker: { color: '#ef4444' },
                hovertemplate: '<b>%{x}</b><br>Leavers: %{y}<extra></extra>'
              }
            ]}
            layout={{
              ...plotlyLayout,
              xaxis: { title: 'Department' },
              yaxis: { title: 'Count' },
              barmode: 'group',
              height: 300,
              showlegend: true,
              legend: { 
                orientation: 'h', 
                y: -0.3, 
                x: 0,
                font: { color: '#fafafa' }
              },
              hovermode: 'x unified'
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>

        {/* Chart 2: Horizontal bar chart of Attrition % by JobRole with Risk Color Coding */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Attrition % by Job Role</h3>
          <PlotlyChart
            data={[{
              x: roleAttritionData.map(d => d.rate),
              y: roleAttritionData.map(d => d.role),
              type: 'bar',
              orientation: 'h',
              marker: {
                color: roleAttritionData.map(d => d.rate > 20 ? '#ef4444' : '#8b7280'),
                line: { color: '#464e5f', width: 1 }
              },
              text: roleAttritionData.map(d => `${d.rate.toFixed(1)}%`),
              textposition: 'outside',
              hovertemplate: '<b>%{y}</b><br>Attrition Rate: %{x:.1f}%<br>Leavers: %{customdata} / %{total}<extra></extra>',
              customdata: roleAttritionData.map(d => d.count),
              total: roleAttritionData.map(d => d.total)
            }]}
            layout={{
              ...plotlyLayout,
              xaxis: { 
                title: 'Attrition Rate (%)',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              yaxis: { 
                title: 'Job Role',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              height: 350,
              showlegend: false,
              margin: { l: 150, r: 100, t: 20, b: 50 },
              annotations: [
                {
                  x: 50,
                  y: -0.15,
                  xref: 'paper',
                  yref: 'paper',
                  text: '<i style="color:#ef4444">Red = High Risk (>20%)</i> | <i style="color:#8b7280">Grey = Normal Risk (≤20%)</i>',
                  showarrow: false,
                  font: { size: 11 }
                }
              ],
              hovermode: 'closest'
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>
      </div>

      {/* Row 3: Geographic & Demographic Trends */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 3: Overlaid Histogram of DistanceFromHome vs Attrition */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Distance from Home vs Attrition</h3>
          <PlotlyChart
            data={[
              {
                x: commuteHistogramData.leavers,
                type: 'histogram',
                name: 'Leavers',
                marker: { color: '#ef4444' },
                opacity: 0.6,
                nbinsx: 15,
                hovertemplate: 'Leavers: %{y}<br>Distance: %{x}km<extra></extra>'
              },
              {
                x: commuteHistogramData.stayers,
                type: 'histogram',
                name: 'Stayers',
                marker: { color: '#10b981' },
                opacity: 0.6,
                nbinsx: 15,
                hovertemplate: 'Stayers: %{y}<br>Distance: %{x}km<extra></extra>'
              }
            ]}
            layout={{
              ...plotlyLayout,
              xaxis: { 
                title: 'Distance from Home (km)',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              yaxis: { 
                title: 'Frequency',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              barmode: 'overlay',
              height: 300,
              showlegend: true,
              legend: { 
                orientation: 'h', 
                y: -0.25, 
                x: 0,
                font: { color: '#fafafa' }
              },
              hovermode: 'closest'
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>

        {/* Chart 3.5: Age vs. Attrition Trend (Line Chart) */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Attrition Risk by Age</h3>
          <PlotlyChart
            data={[{
              x: ageAttritionData.ages,
              y: ageAttritionData.rates,
              type: 'scatter',
              mode: 'lines+markers',
              name: 'Attrition Rate',
              line: { 
                color: '#ef4444', 
                width: 3,
                shape: 'spline'
              },
              marker: {
                size: 6,
                color: '#ef4444',
                symbol: 'circle',
                line: { color: '#fafafa', width: 2 }
              },
              fill: 'tozeroy',
              fillcolor: 'rgba(239, 68, 68, 0.1)',
              hovertemplate: '<b>Age: %{x}</b><br>Attrition Rate: %{y:.1f}%<br>Leavers: %{customdata}<extra></extra>',
              customdata: ageAttritionData.counts
            }]}
            layout={{
              ...plotlyLayout,
              xaxis: { 
                title: 'Age (Years)',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f',
                zeroline: false
              },
              yaxis: { 
                title: 'Attrition Rate (%)',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f',
                range: [0, Math.max(...ageAttritionData.rates) * 1.2 || 100]
              },
              height: 300,
              showlegend: false,
              hovermode: 'x unified',
              margin: { l: 60, r: 30, t: 20, b: 50 }
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>
      </div>

      {/* Row 4: Business Impact Drivers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart 5: Grouped Bar chart of Attrition by BusinessTravel */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Attrition by Business Travel</h3>
          <PlotlyChart
            data={[
              {
                x: travelBarData.categories,
                y: travelBarData.stayers,
                type: 'bar',
                name: 'Stayers',
                marker: { color: '#10b981' },
                hovertemplate: '<b>%{x}</b><br>Stayers: %{y}<extra></extra>'
              },
              {
                x: travelBarData.categories,
                y: travelBarData.leavers,
                type: 'bar',
                name: 'Leavers',
                marker: { color: '#ef4444' },
                hovertemplate: '<b>%{x}</b><br>Leavers: %{y}<extra></extra>'
              }
            ]}
            layout={{
              ...plotlyLayout,
              xaxis: { 
                title: 'Business Travel Frequency',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              yaxis: { 
                title: 'Count',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              barmode: 'group',
              height: 350,
              showlegend: true,
              legend: { 
                orientation: 'h', 
                y: -0.25, 
                x: 0,
                font: { color: '#fafafa' }
              },
              hovermode: 'x unified'
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>

        {/* Chart 4: Box plot of MonthlyIncome by Attrition Status */}
        <div className="bg-[#262730] p-5 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4">Monthly Income by Attrition Status</h3>
          <PlotlyChart
            data={[
              {
                y: incomeBoxData.stayers,
                type: 'box',
                name: 'Stayers',
                marker: { color: '#10b981' },
                boxmean: 'sd',
                hovertemplate: 'Stayers<br>Income: $%{y:,.0f}<extra></extra>'
              },
              {
                y: incomeBoxData.leavers,
                type: 'box',
                name: 'Leavers',
                marker: { color: '#ef4444' },
                boxmean: 'sd',
                hovertemplate: 'Leavers<br>Income: $%{y:,.0f}<extra></extra>'
              }
            ]}
            layout={{
              ...plotlyLayout,
              xaxis: { 
                title: '',
                tickfont: { size: 12 }
              },
              yaxis: { 
                title: 'Monthly Income ($)',
                showline: true,
                linewidth: 1,
                linecolor: '#464e5f'
              },
              height: 350,
              showlegend: true,
              legend: { 
                orientation: 'h', 
                y: -0.25, 
                x: 0,
                font: { color: '#fafafa' }
              },
              hovermode: 'closest'
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>
      </div>

      {/* Row 5: Key Driver Insight (Full Width) */}
      <div className="flex justify-center">
        <div className="w-full lg:w-2/3 bg-[#262730] p-6 rounded-lg border border-[#464e5f]">
          <h3 className="text-white font-medium mb-4 text-center">Burnout Risk (Attrition by OverTime) - PRIMARY DRIVER</h3>
          <PlotlyChart
            data={[{
              values: overtimeDonutData.map(d => d.value),
              labels: overtimeDonutData.map(d => d.label),
              type: 'pie',
              hole: 0.4,
              marker: {
                colors: overtimeDonutData.map(d => d.label === 'Yes' ? '#ef4444' : '#6b7280')
              },
              textinfo: 'label+percent',
              textposition: 'outside'
            }]}
            layout={{
              ...plotlyLayout,
              height: 380,
              showlegend: true
            }}
            style={{ width: '100%' }}
            config={{ displayModeBar: false, responsive: true }}
          />
        </div>
      </div>
    </div>
  );
};

// --- Tab 2: Prediction Engine ---
const PredictionTab = () => {
  const [inputs, setInputs] = useState({
    Age: 30,
    OverTime: 'No',
    JobSatisfaction: 3,
    JobRole: 'Sales Executive',
    DistanceFromHome: 10,
    TotalWorkingYears: 5,
    MaritalStatus: 'Single'
  });
  const [prediction, setPrediction] = useState(null);
  const [advice, setAdvice] = useState('');
  const [loading, setLoading] = useState(false);

  // Styles for selection cards
  const activeCardClass = "bg-indigo-600 border-indigo-600 text-white shadow-lg shadow-indigo-900/20";
  const inactiveCardClass = "bg-[#0e1117] border-gray-700 text-gray-400 hover:border-gray-500 hover:text-gray-200";

  const handlePredict = async () => {
    setLoading(true);
    setPrediction(null);
    setAdvice('');

    // 1. Simulate ML Model Prediction (Heuristic)
    let riskScore = 0.1; // Base risk
    if (inputs.OverTime === 'Yes') riskScore += 0.35;
    if (inputs.JobRole === 'Sales Representative') riskScore += 0.25;
    if (inputs.JobRole === 'Laboratory Technician') riskScore += 0.15;
    if (inputs.DistanceFromHome > 15) riskScore += 0.15;
    if (inputs.JobSatisfaction <= 2) riskScore += 0.20;
    if (inputs.Age < 29) riskScore += 0.1;
    if (inputs.MaritalStatus === 'Single') riskScore += 0.15;
    if (inputs.MaritalStatus === 'Divorced') riskScore += 0.05;

    // Clamp score
    riskScore = Math.min(0.99, riskScore);

    const isHighRisk = riskScore > 0.45;
    setPrediction({
      score: (riskScore * 100).toFixed(0),
      label: isHighRisk ? 'High Risk' : 'Low Risk',
      color: isHighRisk ? 'text-red-500' : 'text-green-500'
    });

    // 2. AI Advice for both High and Low Risk
    try {
      const prompt = `
        An employee with the following profile has been analyzed for retention risk:
        Risk Level: ${isHighRisk ? 'HIGH' : 'LOW'} (Probability: ${(riskScore*100).toFixed(0)}%)
        Age: ${inputs.Age}
        Role: ${inputs.JobRole}
        Marital Status: ${inputs.MaritalStatus}
        Total Working Years: ${inputs.TotalWorkingYears}
        OverTime: ${inputs.OverTime}
        Job Satisfaction: ${inputs.JobSatisfaction}/4
        Commute: ${inputs.DistanceFromHome}km
        
        As an HR Expert, provide 3 specific, actionable strategies for this individual.
        ${isHighRisk ? 'Focus on IMMEDIATE RETENTION interventions.' : 'Focus on LONG-TERM ENGAGEMENT and career growth to maintain their loyalty.'}
        Format as a clean bulleted list.
      `;
      
      if (!ai) {
        setAdvice("AI service is not available. Please configure GEMINI_API_KEY in .env.local");
        setLoading(false);
        return;
      }
      
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: prompt,
      });
      setAdvice(response.text);
    } catch (err) {
      console.error(err);
      setAdvice("Could not generate advice. Please check API Key.");
    }
    setLoading(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 animate-fadeIn">
      {/* Input Form */}
      <div className="lg:col-span-1 bg-[#262730] p-6 rounded-xl border border-[#464e5f] space-y-5">
        <h3 className="text-xl font-semibold text-white mb-4 flex items-center gap-2">
           <Users className="w-5 h-5" /> Employee Profile
        </h3>
        
        <div>
          <label className="block text-xs text-gray-400 mb-2">Job Role</label>
          <select 
            className="w-full bg-[#0e1117] border border-gray-700 text-white rounded p-2 text-sm focus:border-indigo-500 outline-none"
            value={inputs.JobRole}
            onChange={(e) => setInputs({...inputs, JobRole: e.target.value})}
          >
            {['Sales Representative', 'Sales Executive', 'Laboratory Technician', 'Manager', 'Research Scientist'].map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-gray-400 mb-2">Marital Status</label>
          <select 
            className="w-full bg-[#0e1117] border border-gray-700 text-white rounded p-2 text-sm focus:border-indigo-500 outline-none"
            value={inputs.MaritalStatus}
            onChange={(e) => setInputs({...inputs, MaritalStatus: e.target.value})}
          >
            {['Single', 'Married', 'Divorced'].map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-gray-400 mb-2">Age</label>
            <input 
              type="number" 
              className="w-full bg-[#0e1117] border border-gray-700 text-white rounded p-2 text-sm focus:border-indigo-500 outline-none"
              value={inputs.Age}
              onChange={(e) => setInputs({...inputs, Age: parseInt(e.target.value)})}
            />
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-2">Working Years</label>
            <input 
              type="number" 
              className="w-full bg-[#0e1117] border border-gray-700 text-white rounded p-2 text-sm focus:border-indigo-500 outline-none"
              value={inputs.TotalWorkingYears}
              onChange={(e) => setInputs({...inputs, TotalWorkingYears: parseInt(e.target.value)})}
            />
          </div>
        </div>

        <div>
            <label className="block text-xs text-gray-400 mb-2">Distance (km)</label>
             <input 
                type="number" 
                className="w-full bg-[#0e1117] border border-gray-700 text-white rounded p-2 text-sm focus:border-indigo-500 outline-none"
                value={inputs.DistanceFromHome}
                onChange={(e) => setInputs({...inputs, DistanceFromHome: parseInt(e.target.value)})}
              />
        </div>

        {/* OverTime Toggle */}
        <div>
          <label className="block text-xs text-gray-400 mb-2">OverTime Status</label>
          <div className="grid grid-cols-2 gap-3">
            <button
              onClick={() => setInputs({...inputs, OverTime: 'No'})}
              className={`p-3 rounded-xl border flex items-center justify-center gap-2 transition-all duration-200 ${inputs.OverTime === 'No' ? activeCardClass : inactiveCardClass}`}
            >
              <Smile className="w-5 h-5" />
              <span className="text-sm font-medium">Standard Hours</span>
            </button>
            <button
              onClick={() => setInputs({...inputs, OverTime: 'Yes'})}
              className={`p-3 rounded-xl border flex items-center justify-center gap-2 transition-all duration-200 ${inputs.OverTime === 'Yes' ? activeCardClass : inactiveCardClass}`}
            >
              <Clock className="w-5 h-5" />
              <span className="text-sm font-medium">Overtime Active</span>
            </button>
          </div>
        </div>

        {/* Job Satisfaction Selection */}
        <div>
          <label className="block text-xs text-gray-400 mb-2">Job Satisfaction</label>
          <div className="grid grid-cols-4 gap-2">
            {[1, 2, 3, 4].map((level) => {
              const Icon = level === 1 ? Frown : level === 2 ? Meh : level === 3 ? Smile : Laugh;
              return (
                <button
                  key={level}
                  onClick={() => setInputs({...inputs, JobSatisfaction: level})}
                  className={`p-3 rounded-xl border flex flex-col items-center justify-center gap-2 transition-all duration-200 ${inputs.JobSatisfaction === level ? activeCardClass : inactiveCardClass}`}
                >
                  <Icon className="w-6 h-6" />
                  <span className="text-xs font-medium">Level {level}</span>
                </button>
              )
            })}
          </div>
          <div className="flex justify-between px-1 mt-1">
             <span className="text-[10px] text-gray-500">Unhappy</span>
             <span className="text-[10px] text-gray-500">Very Happy</span>
          </div>
        </div>

        <button 
          onClick={handlePredict}
          disabled={loading}
          className="w-full bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-lg font-medium transition-all flex justify-center items-center gap-2 mt-4 shadow-lg shadow-blue-900/20"
        >
          {loading ? <Loader2 className="animate-spin w-4 h-4" /> : 'Analyze Retention Risk'}
        </button>
      </div>

      {/* Output Area */}
      <div className="lg:col-span-2 space-y-6">
        {!prediction && !loading && (
          <div className="h-full flex flex-col items-center justify-center text-gray-500 border-2 border-dashed border-[#464e5f] rounded-xl p-8">
            <Activity className="w-12 h-12 mb-4 opacity-20" />
            <p>Enter profile details and click Analyze to see risk factors.</p>
          </div>
        )}

        {prediction && (
          <div className="bg-[#262730] border border-[#464e5f] rounded-xl overflow-hidden animate-slideUp">
             <div className="p-6 border-b border-[#464e5f] flex justify-between items-center bg-[#1e2025]">
                <div>
                   <h2 className="text-gray-400 text-sm uppercase tracking-wider">Attrition Probability</h2>
                   <div className={`text-4xl font-bold mt-1 ${prediction.color}`}>
                     {prediction.score}% <span className="text-lg text-gray-400">/ {prediction.label}</span>
                   </div>
                </div>
                <div className={`p-3 rounded-full ${prediction.label === 'High Risk' ? 'bg-red-900/30' : 'bg-green-900/30'}`}>
                   {prediction.label === 'High Risk' ? <AlertTriangle className="text-red-500 w-8 h-8" /> : <CheckCircle2 className="text-green-500 w-8 h-8" />}
                </div>
             </div>
             
             {advice && (
               <div className="p-6 bg-[#262730]">
                  <h3 className="text-blue-400 font-semibold mb-3 flex items-center gap-2">
                    <Briefcase className="w-4 h-4" /> Recommended Actions (AI Generated)
                  </h3>
                  <div className="prose prose-invert prose-sm max-w-none text-gray-300">
                    <div className="whitespace-pre-line leading-relaxed bg-[#0e1117] p-4 rounded-lg border border-gray-700">
                      {advice}
                    </div>
                  </div>
               </div>
             )}
          </div>
        )}
      </div>
    </div>
  );
};

// --- Tab 3: AI HR Assistant ---
const AssistantTab = () => {
  const [messages, setMessages] = useState([
    { role: 'model', text: 'Hello! I am RetainAI. I can help you analyze attrition trends based on the DSP_05 notebook findings. What would you like to know?' }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async () => {
    if (!input.trim()) return;
    const userMsg = { role: 'user', text: input };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      if (!ai) {
        setMessages(prev => [...prev, { role: 'model', text: "AI service is not available. Please configure GEMINI_API_KEY in .env.local" }]);
        setLoading(false);
        return;
      }

      const history = messages.map(m => ({
        role: m.role,
        parts: [{ text: m.text }]
      }));

      const chat = ai.chats.create({
        model: 'gemini-3-flash-preview',
        config: {
          systemInstruction: `You are RetainAI. Answer questions strictly based on the following context. If the answer is unknown based on the context, state that you lack data. 
          
          CONTEXT: ${NOTEBOOK_CONTEXT}`,
        },
        history: history
      });

      const result = await chat.sendMessage({ message: input });
      setMessages(prev => [...prev, { role: 'model', text: result.text }]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'model', text: "Error connecting to AI service." }]);
    }
    setLoading(false);
  };

  return (
    <div className="bg-[#262730] border border-[#464e5f] rounded-xl flex flex-col h-[600px] animate-fadeIn">
       <div className="flex-1 overflow-y-auto p-4 space-y-4">
         {messages.map((msg, i) => (
           <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] p-3 rounded-2xl text-sm leading-relaxed ${
                msg.role === 'user' 
                  ? 'bg-blue-600 text-white rounded-br-none' 
                  : 'bg-[#0e1117] text-gray-300 border border-gray-700 rounded-bl-none'
              }`}>
                {msg.text}
              </div>
           </div>
         ))}
         {loading && (
           <div className="flex justify-start">
             <div className="bg-[#0e1117] p-3 rounded-2xl rounded-bl-none border border-gray-700 flex items-center gap-2">
               <Loader2 className="w-4 h-4 animate-spin text-gray-500" />
               <span className="text-gray-500 text-xs">RetainAI is thinking...</span>
             </div>
           </div>
         )}
         <div ref={bottomRef} />
       </div>
       
       <div className="p-4 border-t border-[#464e5f] bg-[#1e2025] rounded-b-xl flex gap-2">
         <input 
            className="flex-1 bg-[#0e1117] text-white border border-gray-700 rounded-lg px-4 py-2 text-sm focus:outline-none focus:border-blue-500"
            placeholder="Ask about attrition drivers (e.g., 'Does overtime affect turnover?')"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSend()}
         />
         <button 
           onClick={handleSend}
           disabled={loading}
           className="bg-blue-600 hover:bg-blue-700 text-white p-2 rounded-lg transition-colors"
         >
           <Send className="w-4 h-4" />
         </button>
       </div>
    </div>
  );
};

// --- Main App Shell ---
const App = () => {
  const [activeTab, setActiveTab] = useState('dashboard');

  useEffect(() => {
    dbg('H4', 'App:mount', 'App mounted');
  }, []);

  return (
    <div className="min-h-screen bg-[#0e1117] p-4 lg:p-8 max-w-[1600px] mx-auto">
      {/* Header */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-gradient-to-tr from-blue-600 to-purple-600 p-2.5 rounded-lg shadow-lg shadow-blue-900/20">
            <Activity className="text-white w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">RetainAI</h1>
            <p className="text-gray-400 text-xs uppercase tracking-widest font-medium">Employee Turnover System</p>
          </div>
        </div>
        <div className="text-xs text-gray-500 border border-gray-800 px-3 py-1 rounded-full bg-[#1e2025]">
           v2.4.0 • Gemini 3.0
        </div>
      </header>

      {/* Navigation */}
      <div className="flex gap-6 border-b border-[#464e5f] mb-8 overflow-x-auto">
        <button 
          onClick={() => setActiveTab('dashboard')}
          className={`pb-3 px-1 text-sm font-medium transition-colors flex items-center gap-2 ${
            activeTab === 'dashboard' 
            ? 'text-white border-b-2 border-blue-500' 
            : 'text-gray-500 hover:text-gray-300'
          }`}
        >
          <Activity className="w-4 h-4" /> Managerial Dashboard
        </button>
        <button 
          onClick={() => setActiveTab('predict')}
          className={`pb-3 px-1 text-sm font-medium transition-colors flex items-center gap-2 ${
            activeTab === 'predict' 
            ? 'text-white border-b-2 border-blue-500' 
            : 'text-gray-500 hover:text-gray-300'
          }`}
        >
          <Briefcase className="w-4 h-4" /> Prediction Engine
        </button>
        <button 
          onClick={() => setActiveTab('assistant')}
          className={`pb-3 px-1 text-sm font-medium transition-colors flex items-center gap-2 ${
            activeTab === 'assistant' 
            ? 'text-white border-b-2 border-blue-500' 
            : 'text-gray-500 hover:text-gray-300'
          }`}
        >
          <MessageSquare className="w-4 h-4" /> AI HR Assistant
        </button>
      </div>

      {/* Content Area */}
      <main>
        {activeTab === 'dashboard' && <DashboardTab />}
        {activeTab === 'predict' && <PredictionTab />}
        {activeTab === 'assistant' && <AssistantTab />}
      </main>
    </div>
  );
};

const rootElement = document.getElementById('root');
if (rootElement) {
  const root = createRoot(rootElement);
  root.render(<App />);
} else {
  console.error('Root element not found!');
}

