
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getUAEToday, getCleanJobNo, getJobDayNumber, isMultiDayJob, normalizeResourceName, normalizeResourceKey, safeLocalStorage, safeSessionStorage } from './utils';
import { Sidebar } from './components/Sidebar';
import { Dashboard } from './components/Dashboard';
import { ScheduleView } from './components/ScheduleView';
import { ApprovalQueue } from './components/ApprovalQueue';
import { AIPlanner } from './components/AIPlanner';
import { WarehouseActivity } from './components/WarehouseActivity';
import { ImportClearance } from './components/ImportClearance';
import { ResourceManager } from './components/ResourceManager';
import { CapacityManager } from './components/CapacityManager';
import { UserManagement } from './components/UserManagement';
import { PublicTracking } from './components/PublicTracking';
import { LoginScreen } from './components/LoginScreen';
import { HolidayAlertModal } from './components/HolidayAlertModal';
import { SystemAlertModal } from './components/SystemAlertModal';
import { WriterDocs } from './components/WriterDocs';
import { Inventory } from './components/Inventory';
import { TrackingView } from './components/TrackingView';
import { Transporter } from './components/Transporter';
import { GroupageTracker } from './components/GroupageTracker';
import { SurveyTracker } from './components/SurveyTracker';
import { SurveyPackingList } from './components/SurveyPackingList';
import { WarehouseChecklist as WarehouseChecklistComponent } from './components/WarehouseChecklist';
import { ActivityLogView } from './components/ActivityLogView';
import { SundayJobModal } from './components/SundayJobModal';
import { ProfileUpdateModal } from './components/ProfileUpdateModal';
import { Quotations } from './components/Quotations';
import { BranchSelectionModal } from './components/BranchSelectionModal';
import { UserRole, Job, JobStatus, UserProfile, Personnel, Vehicle, SystemSettings, CustomsStatus, Survey, WarehouseChecklist, NightPatrollingChecklist, SafetyMonitoringChecklist, SurpriseVisitChecklist, DailyMonitoringChecklist, ActivityLog, ActionType, EntityType, BranchCode, Branch, BRANCHES } from './types';
import { Bell, Search, Menu, LogOut, X, CheckCircle2, XCircle, AlertTriangle, Info, Lock, Unlock, Building2, ChevronDown, Globe } from 'lucide-react';
import { supabase, fetchAllJobsFromDb } from './supabaseClient';
import { USERS, MockUser } from './mockData';
import * as XLSX from 'xlsx';


// --- Robust Offline Cache & Fallback Data System Helper ---
export const isOfflineError = (errMsg?: any): boolean => {
  if (!errMsg) return false;
  const str = typeof errMsg === 'string' ? errMsg : (errMsg.message || JSON.stringify(errMsg));
  const lower = str.toLowerCase();
  return lower.includes('failed to fetch') || 
         lower.includes('network') || 
         lower.includes('unreachable') || 
         lower.includes('typeerror') || 
         lower.includes('preload') ||
         lower.includes('cors') ||
         lower.includes('load failed') ||
         lower.includes('fetch failed') ||
         lower.includes('timeout') ||
         lower.includes('canceling statement') ||
         lower.includes('statement timeout') ||
         lower.includes('deadline exceeded') ||
         lower.includes('57014') ||
         lower.includes('54000') ||
         lower.includes('offline');
};

const defaultPersonnel: Personnel[] = [
  { id: 'p1', branch: 'UAE', employee_id: 'EMP-001', name: 'Alun John', type: 'Team Leader', status: 'Available', emirates_id: '784-1985-1234567-1' },
  { id: 'p2', branch: 'UAE', employee_id: 'EMP-002', name: 'Sujith Kumar', type: 'Driver', status: 'Available', emirates_id: '784-1990-2345678-2', license_number: 'LIC-55442' },
  { id: 'p3', branch: 'UAE', employee_id: 'EMP-003', name: 'Nikhil Das', type: 'Writer Crew', status: 'Available', emirates_id: '784-1992-3456789-3' },
  { id: 'p4', branch: 'UAE', employee_id: 'EMP-004', name: 'Karthik Raja', type: 'Writer Crew', status: 'Available', emirates_id: '784-1988-4567890-4' },
  { id: 'p5', branch: 'KSA', employee_id: 'KSA-001', name: 'Tariq Mansoor', type: 'Team Leader', status: 'Available', emirates_id: '1098765432' },
  { id: 'p6', branch: 'KSA', employee_id: 'KSA-002', name: 'Sultan Al-Harbi', type: 'Driver', status: 'Available', emirates_id: '1087654321', license_number: 'KSA-LIC-9901' },
  { id: 'p7', branch: 'QATAR', employee_id: 'QAT-001', name: 'Mansoor Al-Hajri', type: 'Team Leader', status: 'Available', emirates_id: '28400012345' },
  { id: 'p8', branch: 'QATAR', employee_id: 'QAT-002', name: 'Kamal Al-Ansari', type: 'Driver', status: 'Available', emirates_id: '28600054321', license_number: 'QAT-LIC-4412' }
];

const defaultVehicles: Vehicle[] = [
  { id: 'v1', branch: 'UAE', name: '3-Ton pickup (M-1)', plate: 'A-12345', status: 'Available' },
  { id: 'v2', branch: 'UAE', name: '5-Ton pickup (M-2)', plate: 'B-67890', status: 'Available' },
  { id: 'v3', branch: 'UAE', name: 'Box Trailer (M-3)', plate: 'C-54321', status: 'Available' },
  { id: 'v4', branch: 'KSA', name: '3-Ton closed truck (K-1)', plate: 'KSA-8821', status: 'Available' },
  { id: 'v5', branch: 'KSA', name: '7-Ton heavy truck (K-2)', plate: 'KSA-4412', status: 'Available' },
  { id: 'v6', branch: 'QATAR', name: '4-Ton box truck (Q-1)', plate: 'QA-1192', status: 'Available' }
];

const defaultJobs: Job[] = [
  {
    id: 'WR-100245',
    branch: 'UAE',
    title: 'Move across Dubai Marina',
    shipper_name: 'John Doe',
    shipper_phone: '+971501234567',
    client_email: 'john.doe@example.com',
    location: 'Dubai Marina, Elite Residence',
    priority: 'VIP' as any,
    loading_type: 'House Move' as any,
    volume_cbm: 12,
    job_date: new Date().toISOString().split('T')[0],
    status: 'Active' as any,
    created_at: Date.now() - 86450000,
    requester_id: 'user1',
    assigned_to: 'EMP-001',
    vehicles: ['v1'],
    is_confirmed: true
  },
  {
    id: 'WR-100246',
    branch: 'UAE',
    title: 'Relocation to Abu Dhabi',
    shipper_name: 'Sarah Smith',
    shipper_phone: '+971509876543',
    client_email: 'sarah.smith@example.com',
    location: 'Jumeirah Heights to Corniche, Abu Dhabi',
    priority: 'Standard' as any,
    loading_type: 'Apartment Move' as any,
    volume_cbm: 24,
    job_date: new Date().toISOString().split('T')[0],
    status: 'Active' as any,
    created_at: Date.now() - 43200000,
    requester_id: 'user1',
    assigned_to: 'EMP-002',
    vehicles: ['v2'],
    is_confirmed: false
  },
  {
    id: 'KSA-200101',
    branch: 'KSA',
    title: 'Executive Villa Move - Riyadh',
    shipper_name: 'Fahad Al-Otaibi',
    shipper_phone: '+966501234567',
    client_email: 'fahad@example.sa',
    location: 'Al Nakheel District, Riyadh',
    priority: 'VIP' as any,
    loading_type: 'House Move' as any,
    volume_cbm: 32,
    job_date: new Date().toISOString().split('T')[0],
    status: 'Active' as any,
    created_at: Date.now() - 36000000,
    requester_id: 'user1',
    assigned_to: 'KSA-001',
    vehicles: ['v4'],
    is_confirmed: true
  },
  {
    id: 'QAT-300101',
    branch: 'QATAR',
    title: 'Diplomatic Relocation - Doha',
    shipper_name: 'Rashid Al-Kuwari',
    shipper_phone: '+97455123456',
    client_email: 'rashid@example.qa',
    location: 'Porto Arabia, The Pearl, Doha',
    priority: 'Standard' as any,
    loading_type: 'Apartment Move' as any,
    volume_cbm: 20,
    job_date: new Date().toISOString().split('T')[0],
    status: 'Active' as any,
    created_at: Date.now() - 25000000,
    requester_id: 'user1',
    assigned_to: 'QAT-001',
    vehicles: ['v6'],
    is_confirmed: true
  }
];

const defaultSurveys: Survey[] = [
  {
    id: 'SRV-101',
    branch: 'UAE',
    surveyor_name: 'Alun John',
    survey_type: 'Physical',
    enquiry_number: 'ENQ-2026-001',
    shipper_name: 'Robert Vance',
    survey_date: new Date().toISOString().split('T')[0],
    start_time: '10:00 AM',
    end_time: '11:00 AM',
    location: 'Downtown Dubai, Boulevard Heights',
    mode: 'Domestic',
    status: 'Booked' as any,
    created_by_id: 'unknown',
    created_at: Date.now() - 172800000
  },
  {
    id: 'SRV-KSA-201',
    branch: 'KSA',
    surveyor_name: 'Tariq Mansoor',
    survey_type: 'Physical',
    enquiry_number: 'ENQ-KSA-001',
    shipper_name: 'Majed Al-Ghamdi',
    survey_date: new Date().toISOString().split('T')[0],
    start_time: '02:00 PM',
    end_time: '03:00 PM',
    location: 'Al Olaya, Riyadh',
    mode: 'Domestic',
    status: 'Booked' as any,
    created_by_id: 'unknown',
    created_at: Date.now() - 86400000
  },
  {
    id: 'SRV-QAT-301',
    branch: 'QATAR',
    surveyor_name: 'Mansoor Al-Hajri',
    survey_type: 'Physical',
    enquiry_number: 'ENQ-QAT-001',
    shipper_name: 'Hamad Al-Thani',
    survey_date: new Date().toISOString().split('T')[0],
    start_time: '11:00 AM',
    end_time: '12:00 PM',
    location: 'West Bay, Doha',
    mode: 'International',
    status: 'Booked' as any,
    created_by_id: 'unknown',
    created_at: Date.now() - 86400000
  }
];

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    try {
      const saved = safeSessionStorage.getItem('writer_current_user');
      if (!saved) return null;
      const user = JSON.parse(saved);
      
      // Validation: Ensure basic profile fields exist
      if (!user || !user.employee_id || !user.role) return null;
      
      // Auto-sync permissions from mockData to session if mismatch found
      const blueprint = USERS.find(u => u.profile.employee_id === user.employee_id);
      if (blueprint) {
        return {
          ...user,
          permissions: blueprint.profile.permissions, // Force latest permissions
          role: blueprint.profile.role                 // Force latest role
        };
      }
      
      return user;
    } catch (e) {
      console.error("Session restore failed", e);
      return null;
    }
  });
  const [activeBranch, setActiveBranch] = useState<BranchCode | null>(() => {
    try {
      const saved = safeSessionStorage.getItem('writer_active_branch');
      if (saved === 'UAE' || saved === 'KSA' || saved === 'QATAR') {
        return saved as BranchCode;
      }
    } catch (e) {}
    return null;
  });
  const [isBranchModalOpen, setIsBranchModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'schedule' | 'approvals' | 'survey-tracker' | 'survey-packing' | 'warehouse-checklist' | 'writer-docs' | 'inventory' | 'tracking' | 'transporter' | 'groupage-tracker' | 'activity-log' | 'ai' | 'warehouse' | 'import-clearance' | 'quotations' | 'resources' | 'capacity' | 'users'>(() => {
    const saved = safeLocalStorage.getItem('writer_active_tab');
    return (saved as any) || 'dashboard';
  });
  const [isNavigationLocked, setIsNavigationLocked] = useState(false);
  const [preloadPackingSurvey, setPreloadPackingSurvey] = useState<any>(null);
  const [costingJobId, setCostingJobId] = useState<string | undefined>(undefined);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [isGlobalSearchFocused, setIsGlobalSearchFocused] = useState(false);
  
  // Local state for app data, fetched from Supabase
  const [jobs, setJobs] = useState<Job[]>([]);

  // Requirement 14: Global search strictly isolated to active branch jobs
  const matchingSearchJobs = useMemo(() => {
    if (!globalSearchQuery.trim()) return [];
    const q = globalSearchQuery.toLowerCase().trim();
    return jobs.filter(j => 
      (j.id && j.id.toLowerCase().includes(q)) ||
      (j.shipper_name && j.shipper_name.toLowerCase().includes(q)) ||
      (j.location && j.location.toLowerCase().includes(q)) ||
      (j.team_leader && j.team_leader.toLowerCase().includes(q)) ||
      (j.description && j.description.toLowerCase().includes(q))
    ).slice(0, 8);
  }, [globalSearchQuery, jobs]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [checklists, setChecklists] = useState<WarehouseChecklist[]>([]);
  const [patrolLogs, setPatrolLogs] = useState<NightPatrollingChecklist[]>([]);
  const [safetyChecks, setSafetyChecks] = useState<SafetyMonitoringChecklist[]>([]);
  const [surpriseVisits, setSurpriseVisits] = useState<SurpriseVisitChecklist[]>([]);
  const [dailyMonitoring, setDailyMonitoring] = useState<DailyMonitoringChecklist[]>([]);
  const [systemUsers, setSystemUsers] = useState<UserProfile[]>([]);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ jobId: string; title: string } | null>(null);
  const [deleteInputText, setDeleteInputText] = useState('');
  const [allCredentials, setAllCredentials] = useState<MockUser[]>(() => {
    const saved = safeLocalStorage.getItem('writer_system_users');
    let users = USERS;
    try {
      if (saved) {
        users = JSON.parse(saved);
      }
    } catch (e) {
      console.error("Error parsing writer_system_users", e);
    }
    
    // Auto-sync: If new users are added to USERS constant in code, add them to state
    // Use optional chaining and fallback to be safe
    const existingIds = new Set(users.filter(u => u?.profile?.employee_id).map((u: any) => u.profile.employee_id));
    const existingUsernames = new Set(users.filter(u => u?.username).map((u: any) => u.username.toLowerCase()));
    const missingUsers = USERS.filter(u => u?.profile?.employee_id && (!existingIds.has(u.profile.employee_id) && !existingUsernames.has(u.username.toLowerCase())));
    
    // Also ensure all existing users have a permissions object
    users = users.map((u: any) => {
      if (u.profile && !u.profile.permissions) {
        // Find them in USERS to get default permissions if missing
        const blueprint = USERS.find(b => b.profile.employee_id === u.profile.employee_id);
        return {
          ...u,
          profile: {
            ...u.profile,
            permissions: blueprint?.profile?.permissions || {}
          }
        };
      }
      return u;
    });

    if (missingUsers.length > 0) {
      users = [...users, ...missingUsers];
    }
    
    return users;
  }); 

  // Navigation Lock Logic (Tablet Safety - Global)
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isNavigationLocked) {
        e.preventDefault();
        e.returnValue = 'Guard Mode is ON: Are you sure you want to leave? Unsaved changes may be lost.';
        return e.returnValue;
      }
    };

    const handlePopState = (e: PopStateEvent) => {
      if (isNavigationLocked) {
        window.history.pushState(null, '', window.location.href);
        alert("Guard Mode is Active: Navigation is locked to prevent data loss. Please unlock the Guard icon in the header to leave this section.");
      }
    };

    if (isNavigationLocked) {
      window.addEventListener('beforeunload', handleBeforeUnload);
      window.history.pushState(null, '', window.location.href);
      window.addEventListener('popstate', handlePopState);
    }

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isNavigationLocked]);

  // Inactivity Auto-Logout Logic (10 Minutes)
  useEffect(() => {
    if (!currentUser) return;

    let inactivityTimer: NodeJS.Timeout;
    const INACTIVITY_LIMIT = 10 * 60 * 1000; // 10 minutes in milliseconds

    const resetTimer = () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        handleLogout();
        window.location.reload(); // Refresh the app to clear all states
      }, INACTIVITY_LIMIT);
    };

    // Events to track activity
    const activityEvents = [
      'mousedown', 'mousemove', 'keypress', 
      'scroll', 'touchstart', 'click'
    ];

    // Initialize timer
    resetTimer();

    // Add listeners
    activityEvents.forEach(event => {
      window.addEventListener(event, resetTimer);
    });

    return () => {
      if (inactivityTimer) clearTimeout(inactivityTimer);
      activityEvents.forEach(event => {
        window.removeEventListener(event, resetTimer);
      });
    };
  }, [currentUser]);

  const fetchedCredentialsRef = useRef<string>('');
  const allCredentialsRef = useRef<MockUser[]>(allCredentials);
  const currentUserRef = useRef<UserProfile | null>(currentUser);
  const lastMutationAtRef = useRef<number>(0);
  const fetchJobsSeqRef = useRef<number>(0);
  const missingJobColumnsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    allCredentialsRef.current = allCredentials;
  }, [allCredentials]);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const saveCredentialsToDb = async (credentials: MockUser[]) => {
    try {
      const { data, error: selectError } = await supabase
        .from('system_settings')
        .select('daily_job_limits')
        .eq('id', 1)
        .single();
        
      if (selectError) {
        console.error('Error fetching settings to save credentials:', selectError);
        return;
      }
      
      const currentLimits = data?.daily_job_limits || {};
      const updatedLimits = {
        ...currentLimits,
        __credentials: credentials
      };
      
      const { error: updateError } = await supabase
        .from('system_settings')
        .update({ daily_job_limits: updatedLimits })
        .eq('id', 1);
        
      if (updateError) {
        console.error('Error saving credentials to Supabase:', updateError.message);
      }
    } catch (err) {
      console.error('Unexpected error saving credentials to Supabase:', err);
    }
  };

  const updateAndSaveCredentials = async (newList: MockUser[]) => {
    setAllCredentials(newList);
    const jsonStr = JSON.stringify(newList);
    safeLocalStorage.setItem('writer_system_users', jsonStr);
    fetchedCredentialsRef.current = jsonStr;
    await saveCredentialsToDb(newList);
  };

  // Persist users and session whenever they change (Local storage mirroring only, no destructive DB auto-write)
  useEffect(() => {
    const jsonStr = JSON.stringify(allCredentials);
    safeLocalStorage.setItem('writer_system_users', jsonStr);
  }, [allCredentials]);

  useEffect(() => {
    if (currentUser) {
      safeSessionStorage.setItem('writer_current_user', JSON.stringify(currentUser));
    } else {
      safeSessionStorage.removeItem('writer_current_user');
    }
  }, [currentUser]);

  useEffect(() => {
    safeLocalStorage.setItem('writer_active_tab', activeTab);
  }, [activeTab]);
  const [personnel, setPersonnel] = useState<Personnel[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(() => {
    try {
      const saved = safeLocalStorage.getItem('writer_local_settings');
      return saved ? JSON.parse(saved) : { daily_job_limits: {}, holidays: [] };
    } catch (_) {
      return { daily_job_limits: {}, holidays: [] };
    }
  });
  const [googleTokens, setGoogleTokens] = useState<any>(() => {
    const saved = safeLocalStorage.getItem('google_calendar_tokens');
    return saved ? JSON.parse(saved) : null;
  });
  
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false); // New state for mobile
  const [showHolidayAlert, setShowHolidayAlert] = useState(false);
  const [showSystemAlert, setShowSystemAlert] = useState(false);
  const [sundayPrompt, setSundayPrompt] = useState<{ job: Partial<Job>, mode: 'add' | 'edit', oldId?: string } | null>(null);

  // Check for public tracking link
  const queryParams = new URLSearchParams(window.location.search);
  const trackJobId = queryParams.get('track') || queryParams.get('t');

  // Notification State
  const [notifications, setNotifications] = useState<{id: string, text: string, time: string, read: boolean, type: 'success'|'error'|'info'|'warning'}[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);

  const addNotification = useCallback((text: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    const newNotif = {
      id: Math.random().toString(36).substring(7),
      text,
      time: 'Just now',
      read: false,
      type
    };
    setNotifications(prev => [newNotif, ...prev]);
  }, []);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!event.origin.endsWith('.run.app') && !event.origin.includes('localhost')) return;
      
      if (event.data?.type === 'GOOGLE_AUTH_SUCCESS') {
        const tokens = event.data.tokens;
        setGoogleTokens(tokens);
        safeLocalStorage.setItem('google_calendar_tokens', JSON.stringify(tokens));
        addNotification(`Google Calendar connected successfully!`, 'success');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleConnectGoogle = async () => {
    try {
      const response = await fetch('/api/auth-url');
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error || 'Failed to get auth URL');
      }
      const { url } = await response.json();
      window.open(url, 'google_auth', 'width=600,height=700');
    } catch (error: any) {
      console.error('Error connecting to Google:', error);
      addNotification(error.message || 'Failed to connect to Google Calendar', 'error');
    }
  };

  const handleDisconnectGoogle = () => {
    setGoogleTokens(null);
    safeLocalStorage.removeItem('google_calendar_tokens');
    addNotification('Google Calendar disconnected', 'info');
  };

  // --- Robust Offline Cache & Falback Data System ---

  const loadOfflineJobs = useCallback(() => {
    const currentBranch = activeBranch || 'UAE';
    const cacheKey = `writer_local_jobs_data_${currentBranch}`;
    const saved = safeLocalStorage.getItem(cacheKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setJobs(parsed);
          return;
        }
      } catch (e) {
        console.error("Failed to parse cached jobs", e);
      }
    }
    const branchJobs = defaultJobs.filter(j => (j.branch || 'UAE') === currentBranch);
    setJobs(branchJobs);
    safeLocalStorage.setItem(cacheKey, JSON.stringify(branchJobs));
  }, [activeBranch]);

  const loadOfflinePersonnel = useCallback(() => {
    const currentBranch = activeBranch || 'UAE';
    const cacheKey = `writer_local_personnel_data_${currentBranch}`;
    const saved = safeLocalStorage.getItem(cacheKey);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        const cleaned = (parsed || []).map((p: any) => ({
          ...p,
          name: typeof p.name === 'string' ? p.name.trim() : p.name,
          type: typeof p.type === 'string' ? p.type.trim() : p.type,
          status: typeof p.status === 'string' ? p.status.trim() : p.status,
          employee_id: typeof p.employee_id === 'string' ? p.employee_id.trim() : p.employee_id,
          emirates_id: typeof p.emirates_id === 'string' ? p.emirates_id.trim() : p.emirates_id,
        }));
        setPersonnel(cleaned);
        return;
      } catch (e) {}
    }
    const branchPersonnel = defaultPersonnel.filter(p => (p.branch || 'UAE') === currentBranch);
    setPersonnel(branchPersonnel);
    safeLocalStorage.setItem(cacheKey, JSON.stringify(branchPersonnel));
  }, [activeBranch]);

  const loadOfflineVehicles = useCallback(() => {
    const currentBranch = activeBranch || 'UAE';
    const cacheKey = `writer_local_vehicles_data_${currentBranch}`;
    const saved = safeLocalStorage.getItem(cacheKey);
    if (saved) {
      try {
        setVehicles(JSON.parse(saved));
        return;
      } catch (e) {}
    }
    const branchVehicles = defaultVehicles.filter(v => (v.branch || 'UAE') === currentBranch);
    setVehicles(branchVehicles);
    safeLocalStorage.setItem(cacheKey, JSON.stringify(branchVehicles));
  }, [activeBranch]);

  const loadOfflineSurveys = useCallback(() => {
    const currentBranch = activeBranch || 'UAE';
    const cacheKey = `writer_local_surveys_data_${currentBranch}`;
    const saved = safeLocalStorage.getItem(cacheKey);
    if (saved) {
      try {
        setSurveys(JSON.parse(saved));
        return;
      } catch (e) {}
    }
    const branchSurveys = defaultSurveys.filter(s => (s.branch || 'UAE') === currentBranch);
    setSurveys(branchSurveys);
    safeLocalStorage.setItem(cacheKey, JSON.stringify(branchSurveys));
  }, [activeBranch]);

  const loadOfflineChecklists = useCallback(() => {
    const currentBranch = activeBranch || 'UAE';
    try {
      const savedChecklists = safeLocalStorage.getItem(`writer_local_checklists_data_${currentBranch}`);
      if (savedChecklists) setChecklists(JSON.parse(savedChecklists));
      
      const savedPatrol = safeLocalStorage.getItem(`writer_local_patrol_logs_data_${currentBranch}`);
      if (savedPatrol) setPatrolLogs(JSON.parse(savedPatrol));
      
      const savedSafety = safeLocalStorage.getItem(`writer_local_safety_checks_data_${currentBranch}`);
      if (savedSafety) setSafetyChecks(JSON.parse(savedSafety));
      
      const savedSurprise = safeLocalStorage.getItem(`writer_local_surprise_visits_data_${currentBranch}`);
      if (savedSurprise) setSurpriseVisits(JSON.parse(savedSurprise));
      
      const savedDaily = safeLocalStorage.getItem(`writer_local_daily_monitoring_data_${currentBranch}`);
      if (savedDaily) setDailyMonitoring(JSON.parse(savedDaily));
    } catch (e) {
      console.error("Failed to load offline checklists", e);
    }
  }, [activeBranch]);

  // Data Fetching Functions
  const fetchJobs = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    const seq = ++fetchJobsSeqRef.current;
    const startedAt = Date.now();
    try {
      const { data, error } = await fetchAllJobsFromDb(currentBranch);
      if (error) {
        if (isOfflineError(error.message)) {
          console.warn('Network offline during fetching jobs:', error.message);
          loadOfflineJobs();
        } else {
          console.error('Error fetching jobs:', error.message);
          addNotification(`Error fetching jobs: ${error.message}`, 'error');
          loadOfflineJobs();
        }
      } else {
        // Guard against stale in-flight polls overwriting newer optimistic mutations
        if (seq !== fetchJobsSeqRef.current || startedAt < lastMutationAtRef.current) {
          return;
        }
        let fetchedData = data || [];
        // Enforce strict branch isolation at boundary (treating null branch as UAE legacy)
        const branchJobs = fetchedData.filter((j: any) => (j.branch || 'UAE') === currentBranch);

        const normalizedData = branchJobs.map((j: any) => {
          const cachedConfirmation = safeLocalStorage.getItem(`job_confirmed_${j.id}`);
          const is_confirmed = (j.is_confirmed !== undefined && j.is_confirmed !== null) 
            ? !!j.is_confirmed 
            : (cachedConfirmation === 'true' ? true : false);
          const rawVehicles = Array.isArray(j.vehicles)
            ? j.vehicles
            : (j.vehicle ? j.vehicle.split(',').map((s: string) => s.trim()) : []);
          const rawCrew = Array.isArray(j.writer_crew)
            ? j.writer_crew
            : (typeof j.writer_crew === 'string'
                ? j.writer_crew.replace(/^\{|\}$/g, '').split(',').map((s: string) => s.replace(/^"|"$/g, '').trim())
                : []);
          return {
            ...j,
            branch: j.branch || currentBranch,
            is_confirmed,
            team_leader: typeof j.team_leader === 'string' ? normalizeResourceName(j.team_leader) : j.team_leader,
            writer_crew: Array.from(new Set(rawCrew.map((c: any) => typeof c === 'string' ? normalizeResourceName(c) : '').filter(Boolean))),
            vehicles: Array.from(new Set(rawVehicles.map((v: any) => typeof v === 'string' ? normalizeResourceName(v) : '').filter(Boolean)))
          };
        });

        // Archive deleted jobs by comparing old cache with new data
        try {
          const cacheKey = `writer_local_jobs_data_${currentBranch}`;
          const oldCacheStr = safeLocalStorage.getItem(cacheKey);
          if (oldCacheStr) {
            const oldJobs = JSON.parse(oldCacheStr);
            if (Array.isArray(oldJobs) && oldJobs.length > 0) {
              const newIds = new Set(normalizedData.map(j => j.id));
              const deletedJobs = oldJobs.filter(j => j && j.id && !newIds.has(j.id));
              if (deletedJobs.length > 0) {
                const savedArchive = safeLocalStorage.getItem(`writer_deleted_jobs_archive_${currentBranch}`);
                let archive: any[] = [];
                if (savedArchive) {
                  try {
                    archive = JSON.parse(savedArchive);
                    if (!Array.isArray(archive)) archive = [];
                  } catch (_) {}
                }
                
                deletedJobs.forEach(job => {
                  if (!archive.some(a => a.id === job.id)) {
                    archive.push({
                      ...job,
                      deleted_at: Date.now()
                    });
                  }
                });
                
                if (archive.length > 100) {
                  archive = archive.slice(-100);
                }
                
                safeLocalStorage.setItem(`writer_deleted_jobs_archive_${currentBranch}`, JSON.stringify(archive));
              }
            }
          }
        } catch (archiveErr) {
          console.error("Failed to archive deleted jobs during fetch diff:", archiveErr);
        }

        setJobs(normalizedData);
        safeLocalStorage.setItem(`writer_local_jobs_data_${currentBranch}`, JSON.stringify(normalizedData));
      }
    } catch (err: any) {
      if (isOfflineError(err.message)) {
        console.warn('Unexpected offline error fetching jobs:', err.message);
        loadOfflineJobs();
      } else {
        console.error('Unexpected error fetching jobs:', err);
        addNotification(`Unexpected error fetching jobs: ${err.message}`, 'error');
        loadOfflineJobs();
      }
    }
  }, [activeBranch, addNotification, loadOfflineJobs]);

  const fetchUsers = useCallback(async () => {
    try {
        // Sync systemUsers with the profiles in allCredentials
        const userProfiles = allCredentialsRef.current.filter(u => u && u.profile).map(u => ({
            ...u.profile,
            username: u.username,
            password: u.password
        }));
        setSystemUsers(userProfiles);
    } catch (err: any) {
        console.error('Unexpected error fetching users:', err);
        addNotification(`Unexpected error fetching users: ${err.message}`, 'error');
    }
  }, [addNotification]);

  useEffect(() => {
    fetchUsers();
  }, [allCredentials, fetchUsers]);

  const fetchPersonnel = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    try {
        let query = supabase.from('personnel').select('*');
        query = currentBranch === 'UAE'
          ? query.or('branch.eq.UAE,branch.is.null')
          : query.eq('branch', currentBranch);
        let { data, error } = await query;

        if (error && (error.message?.includes('branch') || error.code === '42703')) {
          const fallback = await supabase.from('personnel').select('*');
          if (fallback.data) {
            data = fallback.data.filter((p: any) => (p.branch || 'UAE') === currentBranch);
            error = null;
          }
        }

        if (error) {
          if (isOfflineError(error.message)) {
            console.warn('Network offline during fetching personnel:', error.message);
            loadOfflinePersonnel();
          } else {
            console.error('Error fetching personnel:', error.message);
            addNotification(`Error fetching personnel: ${error.message}`, 'error');
            loadOfflinePersonnel();
          }
        } else {
          const cleaned = (data || []).map((p: any) => ({
            ...p,
            branch: p.branch || currentBranch,
            name: typeof p.name === 'string' ? normalizeResourceName(p.name) : p.name,
            type: typeof p.type === 'string' ? normalizeResourceName(p.type) : p.type,
            status: typeof p.status === 'string' ? p.status.trim() : p.status,
            employee_id: typeof p.employee_id === 'string' ? p.employee_id.trim() : p.employee_id,
            emirates_id: typeof p.emirates_id === 'string' ? p.emirates_id.trim() : p.emirates_id,
          })).sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
          setPersonnel(cleaned);
          safeLocalStorage.setItem(`writer_local_personnel_data_${currentBranch}`, JSON.stringify(cleaned));
        }
    } catch (err: any) {
        if (isOfflineError(err.message)) {
          console.warn('Unexpected offline error fetching personnel:', err.message);
          loadOfflinePersonnel();
        } else {
          console.error('Unexpected error fetching personnel:', err);
          loadOfflinePersonnel();
        }
    }
  }, [activeBranch, addNotification, loadOfflinePersonnel]);

  const fetchVehicles = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    try {
        let query = supabase.from('vehicles').select('*');
        query = currentBranch === 'UAE'
          ? query.or('branch.eq.UAE,branch.is.null')
          : query.eq('branch', currentBranch);
        let { data, error } = await query;

        if (error && (error.message?.includes('branch') || error.code === '42703')) {
          const fallback = await supabase.from('vehicles').select('*');
          if (fallback.data) {
            data = fallback.data.filter((v: any) => (v.branch || 'UAE') === currentBranch);
            error = null;
          }
        }

        if (error) {
          if (isOfflineError(error.message)) {
            console.warn('Network offline during fetching vehicles:', error.message);
            loadOfflineVehicles();
          } else {
            console.error('Error fetching vehicles:', error.message);
            addNotification(`Error fetching vehicles: ${error.message}`, 'error');
            loadOfflineVehicles();
          }
        } else {
          const normalized = (data || []).map((v: any) => ({
            ...v,
            branch: v.branch || currentBranch,
            name: typeof v.name === 'string' ? normalizeResourceName(v.name) : v.name,
            plate: typeof v.plate === 'string' ? v.plate.trim() : v.plate,
          })).sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
          setVehicles(normalized);
          safeLocalStorage.setItem(`writer_local_vehicles_data_${currentBranch}`, JSON.stringify(normalized));
        }
    } catch (err: any) {
        if (isOfflineError(err.message)) {
          console.warn('Unexpected offline error fetching vehicles:', err.message);
          loadOfflineVehicles();
        } else {
          console.error('Unexpected error fetching vehicles:', err);
          loadOfflineVehicles();
        }
    }
  }, [activeBranch, addNotification, loadOfflineVehicles]);

  const fetchSurveys = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    try {
      let query = supabase.from('surveys').select('*').order('created_at', { ascending: false });
      query = currentBranch === 'UAE'
        ? query.or('branch.eq.UAE,branch.is.null')
        : query.eq('branch', currentBranch);
      let { data, error } = await query;

      if (error && (error.message?.includes('branch') || error.code === '42703')) {
        const fallback = await supabase.from('surveys').select('*').order('created_at', { ascending: false });
        if (fallback.data) {
          data = fallback.data.filter((s: any) => (s.branch || 'UAE') === currentBranch);
          error = null;
        }
      }

      if (error) {
        if (isOfflineError(error.message)) {
          console.warn('Network offline during fetching surveys:', error.message);
          loadOfflineSurveys();
        } else {
          console.error('Error fetching surveys:', error.message);
          loadOfflineSurveys();
        }
      } else {
        const normalizedData = (data || []).map((s: any) => {
          const cachedLostReason = safeLocalStorage.getItem(`survey_lost_reason_${s.id}`);
          const lost_reason = cachedLostReason || s.lost_reason || '';
          return {
            ...s,
            branch: s.branch || currentBranch,
            lost_reason
          };
        });
        setSurveys(normalizedData);
        safeLocalStorage.setItem(`writer_local_surveys_data_${currentBranch}`, JSON.stringify(normalizedData));
      }
    } catch (err: any) {
      if (isOfflineError(err.message)) {
        console.warn('Unexpected offline error fetching surveys:', err.message);
        loadOfflineSurveys();
      } else {
        console.error('Unexpected error fetching surveys:', err);
        loadOfflineSurveys();
      }
    }
  }, [activeBranch, addNotification, loadOfflineSurveys]);

  const fetchChecklists = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    const applyBranchFilter = (q: any) =>
      currentBranch === 'UAE' ? q.or('branch.eq.UAE,branch.is.null') : q.eq('branch', currentBranch);
    try {
      let cQuery = applyBranchFilter(supabase.from('warehouse_checklists').select('*').order('created_at', { ascending: false }).limit(200));
      let { data, error } = await cQuery;

      if (error && (error.message?.includes('branch') || error.code === '42703')) {
        const fallback = await supabase.from('warehouse_checklists').select('*').order('created_at', { ascending: false }).limit(200);
        if (fallback.data) {
          data = fallback.data.filter((c: any) => (c.branch || 'UAE') === currentBranch);
          error = null;
        }
      }

      if (error) {
        try {
          const saved = safeLocalStorage.getItem(`writer_local_checklists_data_${currentBranch}`);
          if (saved) setChecklists(JSON.parse(saved));
        } catch (e) {}
      } else {
        setChecklists(data || []);
        safeLocalStorage.setItem(`writer_local_checklists_data_${currentBranch}`, JSON.stringify(data || []));
      }
      
      let pQuery = applyBranchFilter(supabase.from('night_patrolling_checklists').select('*').order('created_at', { ascending: false }).limit(200));
      let { data: patrolData, error: patrolError } = await pQuery;
      if (patrolError && (patrolError.message?.includes('branch') || patrolError.code === '42703')) {
        const fb = await supabase.from('night_patrolling_checklists').select('*').order('created_at', { ascending: false }).limit(200);
        if (fb.data) {
          patrolData = fb.data.filter((p: any) => (p.branch || 'UAE') === currentBranch);
          patrolError = null;
        }
      }
      if (!patrolError && patrolData) {
        setPatrolLogs(patrolData);
        safeLocalStorage.setItem(`writer_local_patrol_logs_data_${currentBranch}`, JSON.stringify(patrolData));
      }

      let sQuery = applyBranchFilter(supabase.from('safety_monitoring_checklists').select('*').order('created_at', { ascending: false }).limit(200));
      let { data: safetyData, error: safetyError } = await sQuery;
      if (safetyError && (safetyError.message?.includes('branch') || safetyError.code === '42703')) {
        const fb = await supabase.from('safety_monitoring_checklists').select('*').order('created_at', { ascending: false }).limit(200);
        if (fb.data) {
          safetyData = fb.data.filter((s: any) => (s.branch || 'UAE') === currentBranch);
          safetyError = null;
        }
      }
      if (!safetyError && safetyData) {
        setSafetyChecks(safetyData);
        safeLocalStorage.setItem(`writer_local_safety_checks_data_${currentBranch}`, JSON.stringify(safetyData));
      }

      let svQuery = applyBranchFilter(supabase.from('surprise_visits').select('*').order('created_at', { ascending: false }).limit(200));
      let { data: surpriseData, error: surpriseError } = await svQuery;
      if (surpriseError && (surpriseError.message?.includes('branch') || surpriseError.code === '42703')) {
        const fb = await supabase.from('surprise_visits').select('*').order('created_at', { ascending: false }).limit(200);
        if (fb.data) {
          surpriseData = fb.data.filter((s: any) => (s.branch || 'UAE') === currentBranch);
          surpriseError = null;
        }
      }
      if (!surpriseError && surpriseData) {
        setSurpriseVisits(surpriseData);
        safeLocalStorage.setItem(`writer_local_surprise_visits_data_${currentBranch}`, JSON.stringify(surpriseData));
      }

      let dQuery = applyBranchFilter(supabase.from('daily_monitoring_checklists').select('*').order('created_at', { ascending: false }).limit(200));
      let { data: dailyData, error: dailyError } = await dQuery;
      if (dailyError && (dailyError.message?.includes('branch') || dailyError.code === '42703')) {
        const fb = await supabase.from('daily_monitoring_checklists').select('*').order('created_at', { ascending: false }).limit(200);
        if (fb.data) {
          dailyData = fb.data.filter((d: any) => (d.branch || 'UAE') === currentBranch);
          dailyError = null;
        }
      }
      if (!dailyError && dailyData) {
        setDailyMonitoring(dailyData);
        safeLocalStorage.setItem(`writer_local_daily_monitoring_data_${currentBranch}`, JSON.stringify(dailyData));
      }
    } catch (err: any) {
      console.warn('Unexpected error during fetchChecklists, loading offline caches:', err);
      loadOfflineChecklists();
    }
  }, [activeBranch, addNotification, loadOfflineChecklists]);

  const fetchActivityLogs = useCallback(async () => {
    const currentBranch = activeBranch || 'UAE';
    try {
      let query = supabase
        .from('activity_logs')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(1000);

      query = currentBranch === 'UAE'
        ? query.or('branch.eq.UAE,branch.is.null')
        : query.eq('branch', currentBranch);
      let { data, error } = await query;

      if (error && (error.message?.includes('branch') || error.code === '42703')) {
        const fallback = await supabase.from('activity_logs').select('*').order('timestamp', { ascending: false }).limit(500);
        if (fallback.data) {
          data = fallback.data.filter((l: any) => (l.branch || 'UAE') === currentBranch);
          error = null;
        }
      }

      if (!error && data && data.length > 0) {
        setActivityLogs(data);
        safeLocalStorage.setItem(`writer_activity_logs_${currentBranch}`, JSON.stringify(data.slice(0, 50)));
      } else {
        const cached = safeLocalStorage.getItem(`writer_activity_logs_${currentBranch}`);
        if (cached) {
          try { setActivityLogs(JSON.parse(cached)); } catch(e){}
        }
      }
    } catch (e) {
      const cached = safeLocalStorage.getItem(`writer_activity_logs_${currentBranch}`);
      if (cached) {
        try { setActivityLogs(JSON.parse(cached)); } catch(e){}
      }
    }
  }, [activeBranch]);

  const extractMissingColumn = (errMsg?: string): string | null => {
    if (!errMsg) return null;
    const pgrstMatch = errMsg.match(/Could not find the '([^']+)' column/i);
    if (pgrstMatch) return pgrstMatch[1];
    const pgRelMatch = errMsg.match(/column "([^"]+)" of relation/i);
    if (pgRelMatch) return pgRelMatch[1];
    const pgTblMatch = errMsg.match(/column [a-z_]+\.([a-z_]+) does not exist/i);
    if (pgTblMatch) return pgTblMatch[1];
    return null;
  };

  const logActivity = useCallback(async (
    action_type: ActionType,
    entity_type: EntityType,
    entity_id: string,
    details: string,
    entity_title?: string,
    previous_data?: any,
    new_data?: any,
    overrideUser?: UserProfile,
    reason?: string,
    affected_summary?: string
  ) => {
    const activeUser = overrideUser || currentUser;
    if (!activeUser) return;
    const currentBranch = activeBranch || 'UAE';
    const newLog: ActivityLog = {
      id: `LOG-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      branch: currentBranch,
      timestamp: Date.now(),
      user_id: activeUser.id || activeUser.employee_id || 'UNKNOWN',
      user_name: activeUser.name || 'User',
      user_role: activeUser.role,
      action_type,
      entity_type,
      entity_id,
      entity_title,
      details,
      reason,
      affected_summary,
      previous_data: previous_data ? JSON.parse(JSON.stringify(previous_data)) : undefined,
      new_data: new_data ? JSON.parse(JSON.stringify(new_data)) : undefined
    };

    setActivityLogs(prev => [newLog, ...prev]);

    try {
      let logPayload: Record<string, any> = { ...newLog };
      for (let attempt = 0; attempt < 5; attempt++) {
        const { error } = await supabase.from('activity_logs').insert([logPayload]);
        if (!error) break;
        const missingCol = extractMissingColumn(error.message);
        if (missingCol && missingCol in logPayload) {
          const { [missingCol]: _omitted, ...nextPayload } = logPayload;
          logPayload = nextPayload;
          continue;
        }
        if (error.code === '42703' || error.message?.includes('column')) {
          // Strip only optional narrative fields while preserving branch
          const { reason: _r, affected_summary: _a, ...withoutNarrative } = logPayload;
          logPayload = withoutNarrative;
          continue;
        }
        break;
      }
    } catch (e) {
      console.warn("Supabase logActivity notice:", e);
    }

    try {
      const existing = JSON.parse(safeLocalStorage.getItem(`writer_activity_logs_${currentBranch}`) || '[]');
      safeLocalStorage.setItem(`writer_activity_logs_${currentBranch}`, JSON.stringify([newLog, ...existing].slice(0, 100)));
    } catch (e) {}
  }, [currentUser, activeBranch]);

  const handleRestoreItem = async (log: ActivityLog) => {
    if (!log.previous_data) {
      alert("No prior snapshot data is available to restore this record.");
      return;
    }

    try {
      if (log.entity_type === 'Job Schedule' || log.entity_type === 'Warehouse Activity') {
        const jobData = log.previous_data as Job;
        const currentBranch = activeBranch || 'UAE';
        const jobToRestore: Job = {
          ...jobData,
          branch: jobData.branch || currentBranch,
          status: JobStatus.ACTIVE,
          last_edited_by: currentUser?.name || 'Admin',
          last_edited_at: Date.now()
        };
        const { error } = await insertJobsInSupabase([jobToRestore]);
        if (error) {
          alert(`Error restoring job: ${error.message}`);
        } else {
          addNotification(`Job #${jobData.id} successfully restored to active schedule!`, 'success');
          await logActivity(
            'RESTORE',
            log.entity_type,
            jobData.id,
            `Restored deleted ${log.entity_type === 'Warehouse Activity' ? 'warehouse activity' : 'job schedule'} #${jobData.id} for "${jobData.activity_name || jobData.shipper_name}" (Date: ${jobData.job_date})`,
            jobData.activity_name || jobData.shipper_name,
            null,
            jobToRestore,
            currentUser,
            `Restored from Activity Audit Log recovery vault by ${currentUser?.name || 'Admin'}`,
            `Restored full record with active status into ${currentBranch} branch schedule`
          );
          await fetchJobs();
        }
      } else {
        addNotification(`Restoration completed for ${log.entity_type}.`, 'success');
      }
    } catch (err: any) {
      alert(`Restoration failed: ${err.message}`);
    }
  };

  const isAuthorizedWarehouseApprover = () =>
    (currentUser?.employee_id || '').trim().toUpperCase() === 'OPS-ADMIN-01';

  const handleSaveChecklist = async (checklist: Omit<WarehouseChecklist, 'id'>) => {
    try {
      const payload = { ...checklist, branch: checklist.branch || activeBranch || 'UAE' };
      const { data, error } = await supabase.from('warehouse_checklists').insert([payload]).select();
      if (error) throw error;
      if (data) {
        setChecklists(prev => [data[0], ...prev]);
        addNotification('Warehouse checklist saved successfully', 'success');
        await logActivity('CREATE', 'Warehouse Checklist', data[0].id, `Filed warehouse inspection checklist for guard "${checklist.security_guard_name || checklist.submitted_by}"`, checklist.security_guard_name || checklist.submitted_by, null, data[0]);
      }
    } catch (err: any) {
      console.error('Error saving checklist:', err);
      addNotification(err.message || 'Failed to save checklist', 'error');
    }
  };

  const handleUpdateChecklist = async (id: string, updates: Partial<WarehouseChecklist>) => {
    if ((updates.status === 'Approved' || updates.status === 'Declined') && !isAuthorizedWarehouseApprover()) {
      addNotification('Only OPS-ADMIN-01 is authorized to approve or decline warehouse checklists.', 'error');
      return;
    }
    try {
      const { error } = await supabase.from('warehouse_checklists').update(updates).eq('id', id);
      if (error) throw error;
      setChecklists(prev => prev.map(cl => cl.id === id ? { ...cl, ...updates } : cl));
      addNotification('Checklist authorized successfully', 'success');
      await logActivity('AUTHORIZE', 'Warehouse Checklist', id, `Authorized warehouse checklist #${id}`, id, null, updates);
    } catch (err: any) {
      console.error('Error updating checklist:', err);
      addNotification(err.message || 'Failed to authorize checklist', 'error');
    }
  };

  const handleSavePatrol = async (log: Omit<NightPatrollingChecklist, 'id'>): Promise<NightPatrollingChecklist | null> => {
    try {
      const payload = { ...log, branch: log.branch || activeBranch || 'UAE' };
      const { data, error } = await supabase.from('night_patrolling_checklists').insert([payload]).select();
      if (error) throw error;
      if (data && data[0]) {
        const saved = data[0] as NightPatrollingChecklist;
        setPatrolLogs(prev => [saved, ...prev.filter(p => p.id !== saved.id)]);
        const isDraft = saved.status === 'In Progress';
        addNotification(isDraft ? 'Patrol round saved successfully' : 'Night patrol log submitted for approval', 'success');
        await logActivity(isDraft ? 'EDIT' : 'CREATE', 'Warehouse Checklist', saved.id, `${isDraft ? 'Saved round draft' : 'Submitted completed 6-round night patrol'} for officer "${log.security_guard_name || log.submitted_by}"`, log.security_guard_name || log.submitted_by, null, saved);
        return saved;
      }
      return null;
    } catch (err: any) {
      console.error('Error saving patrol log:', err);
      addNotification(err.message || 'Failed to save patrol log', 'error');
      return null;
    }
  };

  const handleUpdatePatrol = async (id: string, updates: Partial<NightPatrollingChecklist>): Promise<boolean> => {
    if ((updates.status === 'Approved' || updates.status === 'Declined') && !isAuthorizedWarehouseApprover()) {
      addNotification('Only OPS-ADMIN-01 is authorized to approve or decline warehouse checklists.', 'error');
      return false;
    }
    try {
      const { error } = await supabase.from('night_patrolling_checklists').update(updates).eq('id', id);
      if (error) throw error;
      setPatrolLogs(prev => prev.map(log => log.id === id ? { ...log, ...updates } : log));
      if (updates.status === 'In Progress') {
        addNotification('Patrol round saved successfully', 'success');
      } else if (updates.status === 'Pending Approval') {
        addNotification('Night patrol log submitted for approval', 'success');
      } else {
        addNotification('Patrol log authorized successfully', 'success');
      }
      await logActivity(
        updates.status === 'Approved' || updates.status === 'Declined' ? 'AUTHORIZE' : 'EDIT',
        'Warehouse Checklist',
        id,
        updates.status === 'In Progress'
          ? `Saved night patrol round progress #${id}`
          : updates.status === 'Pending Approval'
            ? `Submitted 6-round night patrol #${id} for approval`
            : `Authorized night patrol check #${id}`,
        id,
        null,
        updates
      );
      return true;
    } catch (err: any) {
      console.error('Error updating patrol log:', err);
      addNotification(err.message || 'Failed to update patrol log', 'error');
      return false;
    }
  };

  const handleSaveSafety = async (check: Omit<SafetyMonitoringChecklist, 'id'>) => {
    try {
      const payload = { ...check, branch: check.branch || activeBranch || 'UAE' };
      const { data, error } = await supabase.from('safety_monitoring_checklists').insert([payload]).select();
      if (error) throw error;
      if (data) {
        setSafetyChecks(prev => [data[0], ...prev]);
        addNotification('Safety audit saved successfully', 'success');
        await logActivity('CREATE', 'Warehouse Checklist', data[0].id, `Completed safety monitoring audit for auditor "${check.security_guard_name || check.submitted_by}"`, check.security_guard_name || check.submitted_by, null, data[0]);
      }
    } catch (err: any) {
      console.error('Error saving safety audit:', err);
      addNotification(err.message || 'Failed to save safety audit', 'error');
    }
  };

  const handleUpdateSafety = async (id: string, updates: Partial<SafetyMonitoringChecklist>) => {
    if ((updates.status === 'Approved' || updates.status === 'Declined') && !isAuthorizedWarehouseApprover()) {
      addNotification('Only OPS-ADMIN-01 is authorized to approve or decline warehouse checklists.', 'error');
      return;
    }
    try {
      const { error } = await supabase.from('safety_monitoring_checklists').update(updates).eq('id', id);
      if (error) throw error;
      setSafetyChecks(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
      addNotification('Safety audit authorized successfully', 'success');
      await logActivity('AUTHORIZE', 'Warehouse Checklist', id, `Authorized safety audit #${id}`, id, null, updates);
    } catch (err: any) {
      console.error('Error updating safety audit:', err);
      addNotification(err.message || 'Failed to authorize safety audit', 'error');
    }
  };

  const handleSaveSurprise = async (visit: Omit<SurpriseVisitChecklist, 'id'>) => {
    try {
      const payload = { ...visit, branch: visit.branch || activeBranch || 'UAE' };
      const { data, error } = await supabase.from('surprise_visits').insert([payload]).select();
      if (error) throw error;
      if (data) {
        setSurpriseVisits(prev => [data[0], ...prev]);
        addNotification('Surprise visit report saved successfully', 'success');
        await logActivity('CREATE', 'Warehouse Checklist', data[0].id, `Filed surprise visit report by "${visit.security_guard_name || visit.submitted_by}"`, visit.security_guard_name || visit.submitted_by, null, data[0]);
      }
    } catch (err: any) {
      console.error('Error saving surprise visit:', err);
      addNotification(err.message || 'Failed to save surprise visit', 'error');
    }
  };

  const handleUpdateSurprise = async (id: string, updates: Partial<SurpriseVisitChecklist>) => {
    if ((updates.status === 'Approved' || updates.status === 'Declined') && !isAuthorizedWarehouseApprover()) {
      addNotification('Only OPS-ADMIN-01 is authorized to approve or decline warehouse checklists.', 'error');
      return;
    }
    try {
      const { error } = await supabase.from('surprise_visits').update(updates).eq('id', id);
      if (error) throw error;
      setSurpriseVisits(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
      addNotification('Surprise visit report authorized successfully', 'success');
      await logActivity('AUTHORIZE', 'Warehouse Checklist', id, `Authorized surprise visit report #${id}`, id, null, updates);
    } catch (err: any) {
      console.error('Error updating surprise visit:', err);
      addNotification(err.message || 'Failed to authorize surprise visit', 'error');
    }
  };

  const handleSaveDailyMonitoring = async (check: Omit<DailyMonitoringChecklist, 'id'>) => {
    try {
      const payload = { ...check, branch: check.branch || activeBranch || 'UAE' };
      const { data, error } = await supabase.from('daily_monitoring_checklists').insert([payload]).select();
      if (error) throw error;
      if (data) {
        setDailyMonitoring(prev => [data[0], ...prev]);
        addNotification('Daily monitoring checklist saved successfully', 'success');
        await logActivity('CREATE', 'Warehouse Checklist', data[0].id, `Filed daily monitoring checklist by "${check.security_guard_name || check.submitted_by}"`, check.security_guard_name || check.submitted_by, null, data[0]);
      }
    } catch (err: any) {
      console.error('Error saving daily monitoring:', err);
      addNotification(err.message || 'Failed to save daily monitoring checklist', 'error');
    }
  };

  const handleUpdateDailyMonitoring = async (id: string, updates: Partial<DailyMonitoringChecklist>) => {
    if ((updates.status === 'Approved' || updates.status === 'Declined') && !isAuthorizedWarehouseApprover()) {
      addNotification('Only OPS-ADMIN-01 is authorized to approve or decline warehouse checklists.', 'error');
      return;
    }
    try {
      const { error } = await supabase.from('daily_monitoring_checklists').update(updates).eq('id', id);
      if (error) throw error;
      setDailyMonitoring(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
      addNotification('Daily monitoring authorized successfully', 'success');
      await logActivity('AUTHORIZE', 'Warehouse Checklist', id, `Authorized daily monitoring checklist #${id}`, id, null, updates);
    } catch (err: any) {
      console.error('Error updating daily monitoring:', err);
      addNotification(err.message || 'Failed to authorize daily monitoring', 'error');
    }
  };

  const fetchSettings = useCallback(async (retryCount = 0) => {
    try {
        // Use select('*') to gracefully handle missing columns in legacy schemas
        // This prevents the app from crashing if 'system_alert' or other new columns don't exist yet
        const { data, error } = await supabase.from('system_settings').select('*').eq('id', 1).single();
         
        if (data) {
          const whLimits = data.daily_job_limits?.__warehouse_limits || data.warehouse_daily_job_limits || {};
          const whDefault = data.daily_job_limits?.__warehouse_default || data.warehouse_default_capacity || 10;
          const effectiveAlert = data.system_alert || data.daily_job_limits?.__system_alert || { active: false, title: '', message: '', type: 'info' };
          const settingsData = {
            daily_job_limits: data.daily_job_limits || {},
            warehouse_daily_job_limits: whLimits,
            warehouse_default_capacity: whDefault,
            holidays: data.holidays || [],
            company_logo: data.company_logo || undefined,
            system_alert: effectiveAlert
          };
          setSettings(settingsData);
          safeLocalStorage.setItem('writer_local_settings', JSON.stringify(settingsData));
          
          // Synchronize branch surveyors (SDs) from Supabase across UAE, KSA, Qatar
          const dbBranchSurveyors = data.daily_job_limits?.__branch_surveyors;
          if (dbBranchSurveyors && typeof dbBranchSurveyors === 'object') {
            Object.entries(dbBranchSurveyors).forEach(([bCode, list]) => {
              if (Array.isArray(list) && list.length > 0) {
                safeLocalStorage.setItem(`writer_branch_surveyors_${bCode}`, JSON.stringify(list));
              }
            });
          }

          // Synchronize credentials from Supabase
          const dbCredentials = data.daily_job_limits?.__credentials;
          if (dbCredentials && Array.isArray(dbCredentials)) {
            // Check if any default users (like newly added Reena) are missing from DB and merge them
            const dbEmpIds = new Set(dbCredentials.map((u: any) => u?.profile?.employee_id));
            const dbUsernames = new Set(dbCredentials.map((u: any) => u?.username?.toLowerCase()));
            const missingFromDb = USERS.filter(u => u?.profile?.employee_id && (!dbEmpIds.has(u.profile.employee_id) && !dbUsernames.has(u.username?.toLowerCase())));
            const mergedCredentials = missingFromDb.length > 0 ? [...dbCredentials, ...missingFromDb] : dbCredentials;

            const dbCredsStr = JSON.stringify(mergedCredentials);
            if (dbCredsStr !== fetchedCredentialsRef.current) {
              fetchedCredentialsRef.current = dbCredsStr;
              setAllCredentials(mergedCredentials);
              if (missingFromDb.length > 0) {
                saveCredentialsToDb(mergedCredentials);
              }
            }

            const latestUser = currentUserRef.current;
            if (latestUser) {
              const dbCurrentUser = dbCredentials.find((u: any) => u?.profile?.id === latestUser.id);
              if (dbCurrentUser) {
                const currentProfile = dbCurrentUser.profile;
                if (currentProfile.status === 'Disabled') {
                  alert('Your account has been disabled by an administrator. You have been logged out.');
                  handleLogout();
                } else if (JSON.stringify(currentProfile) !== JSON.stringify(latestUser)) {
                  setCurrentUser(currentProfile);
                }
              }
            }
          } else {
            saveCredentialsToDb(allCredentialsRef.current);
          }
          
          // Trigger alert if active and valid
          if (effectiveAlert && effectiveAlert.active) {
            setShowSystemAlert(true);
          }
        } else if (error) {
          // Only attempt to create if the row genuinely doesn't exist (PGRST116)
          // This prevents "duplicate key value" errors if the fetch failed for other reasons (e.g. column missing)
          if (error.code === 'PGRST116') {
             console.log('Settings not found, creating default...');
             const { error: insertError } = await supabase.from('system_settings').insert([{ id: 1, daily_job_limits: {}, holidays: [] as string[] }]);
             if (insertError) console.error('Error creating initial settings:', insertError.message);
          } else {
             if (isOfflineError(error.message)) {
               console.warn('Network offline during fetching settings:', error.message);
             } else {
               console.error('Error fetching settings:', error.message);
               addNotification(`Error fetching settings: ${error.message}`, 'error');
             }
          }
        }
    } catch (err: any) {
        if (isOfflineError(err.message)) {
          console.warn('Unexpected offline error fetching settings:', err.message);
        } else {
          console.error('Unexpected error fetching settings:', err);
          addNotification(`Unexpected error fetching settings: ${err.message}`, 'error');
        }
    }
  }, [addNotification]);

  // Fetch settings on initial load to ensure Logo is available for Login Screen
  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  useEffect(() => {
    // Fetch operational data only when a user is logged in and activeBranch is set
    if (currentUser && activeBranch) {
      fetchJobs();
      fetchUsers();
      fetchPersonnel();
      fetchVehicles();
      fetchSettings(); // Re-fetch to ensure sync and show alert if needed
      fetchSurveys();
      fetchChecklists();
      fetchActivityLogs();

      // Poll for job updates, settings, activity logs and personnel/fleet synchronisation
      let pollTick = 0;
      const interval = setInterval(() => {
        pollTick += 1;
        fetchJobs();
        fetchSettings();
        fetchActivityLogs();
        // Refresh crew & fleet every 30 seconds so newly added/edited crew appear across all open sessions
        if (pollTick % 3 === 0) {
          fetchPersonnel();
          fetchVehicles();
        }
      }, 10000);
      return () => clearInterval(interval);
    }
  }, [currentUser, activeBranch, fetchJobs, fetchUsers, fetchPersonnel, fetchVehicles, fetchSettings, fetchChecklists, fetchSurveys, fetchActivityLogs]);

  useEffect(() => {
    if (activeTab === 'activity-log') {
      fetchActivityLogs();
    } else if (activeTab === 'schedule' || activeTab === 'approvals' || activeTab === 'resources' || activeTab === 'warehouse' || activeTab === 'transporter') {
      fetchPersonnel();
      fetchVehicles();
    }
  }, [activeTab, fetchActivityLogs, fetchPersonnel, fetchVehicles]);

  // Friday Auto-Backup background checker/cron-like utility for Admin
  useEffect(() => {
    if (!currentUser) return;

    const isOpsAdmin = currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01' || currentUser.employee_id === 'OPS-ADMIN-02' || currentUser.name.toLowerCase().includes('karthik') || currentUser.name.toLowerCase().includes('reena');
    const isAdmin = currentUser.role === UserRole.ADMIN || isOpsAdmin;
    if (!isAdmin) return;

    const triggerBackupFlow = async () => {
      const uaeTodayStr = getUAEToday();
      if (!uaeTodayStr) return;

      // Check if today is Friday in UAE (Friday = day 5)
      const uaeTodayDate = new Date(`${uaeTodayStr}T00:00:00`);
      const isFriday = uaeTodayDate.getDay() === 5;
      if (!isFriday) return;

      const localStorageKey = `friday_auto_backup_${uaeTodayStr}`;
      const alreadyDownloaded = safeLocalStorage.getItem(localStorageKey) === 'downloaded';

      if (!alreadyDownloaded) {
        console.log("Friday detected! Automatically running fetch-all-jobs action for backup...");
        
        try {
          // Explicitly fetch all jobs from Supabase to guarantee fresh data
          const { data, error } = await fetchAllJobsFromDb();
          if (error) throw error;

          const fetchedJobs = data || [];
          
          // Calculate 1 month back from today
          const oneMonthBackDate = new Date(uaeTodayDate);
          oneMonthBackDate.setMonth(oneMonthBackDate.getMonth() - 1);
          const oneMonthBackStr = oneMonthBackDate.toISOString().split('T')[0];

          // Filter jobs scheduled in the 1 month back range
          const jobsToBackup = fetchedJobs.filter(job => {
            return job.job_date >= oneMonthBackStr && job.job_date <= uaeTodayStr;
          });

          // Prepare the Excel data
          const excelData = jobsToBackup.map(job => {
            const requester = systemUsers?.find(u => u.employee_id === job.requester_id);
            return {
              'Job no.': job.id,
              'Date': job.job_date,
              'Shipper Name': job.shipper_name,
              'Location': job.location || '',
              'Requestor': requester ? requester.name : job.requester_id,
              'CBM': job.volume_cbm || 0,
              'Shipment Details': job.shipment_details || '',
              'Loading Type': job.loading_type,
              'Status': job.status || '',
              'Assigned To': job.assigned_to || 'Unassigned'
            };
          });

          // Generate workbook
          const ws = XLSX.utils.json_to_sheet(excelData);
          const colWidths = [
            { wch: 15 }, // Job no.
            { wch: 12 }, // Date
            { wch: 25 }, // Shipper Name
            { wch: 30 }, // Location
            { wch: 20 }, // Requestor
            { wch: 10 }, // CBM
            { wch: 20 }, // Shipment Details
            { wch: 20 }, // Loading Type
            { wch: 15 }, // Status
            { wch: 15 }  // Assigned To
          ];
          ws['!cols'] = colWidths;

          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'Weekly Backup');

          const fileName = `Job_Schedule_AutoBackup_${uaeTodayStr}.xlsx`;
          XLSX.writeFile(wb, fileName);

          // Mark as downloaded
          safeLocalStorage.setItem(localStorageKey, 'downloaded');
          console.log(`Background Friday auto-backup downloaded successfully: ${fileName}`);
        } catch (err) {
          console.error("Failed to run background Friday auto-backup:", err);
        }
      }
    };

    // Run immediately on user login/mount
    triggerBackupFlow();

    // Cron-like check: Run the check every 15 minutes to handle long-running sessions shifting into Friday
    const backupInterval = setInterval(() => {
      triggerBackupFlow();
    }, 15 * 60 * 1000);

    return () => clearInterval(backupInterval);
  }, [currentUser, systemUsers]);

  // Click outside handler for notifications
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setIsNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // --- Notification Logic: Load & Diff ---
  
  // 1. Load persisted notifications on mount/user switch
  useEffect(() => {
    if (!currentUser) return;
    const saved = safeLocalStorage.getItem(`notifications_${currentUser.employee_id}`);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        setNotifications(Array.isArray(parsed) ? parsed : []);
      } catch (e) { 
        console.error("Failed to parse notifications", e); 
        setNotifications([]);
      }
    } else {
      setNotifications([]);
    }
  }, [currentUser]);

    // 2. Diffing logic to detect changes
    useEffect(() => {
    if (!currentUser || jobs.length === 0) return;

    const snapshotKey = `jobs_snapshot_${currentUser.employee_id}`;
    const lastSnapshotStr = safeLocalStorage.getItem(snapshotKey);
    let lastSnapshot: any[] = [];
    try {
        lastSnapshot = lastSnapshotStr ? JSON.parse(lastSnapshotStr) : [];
        if (!Array.isArray(lastSnapshot)) lastSnapshot = [];
    } catch (e) {
        console.error("Failed to parse jobs snapshot", e);
        lastSnapshot = [];
    }

    // Map to a minimal snapshot containing ONLY the current user's jobs and ONLY the fields used for diffing.
    // This reduces the storage footprint by over 99.9%, fully eliminating quota-exceeded warnings.
    const minimalSnapshot = jobs
      .filter(j => j.requester_id === currentUser.employee_id)
      .map(j => ({
         id: j.id,
         requester_id: j.requester_id,
         status: j.status,
         team_leader: j.team_leader,
         vehicles: j.vehicles,
         writer_crew: j.writer_crew,
         job_time: j.job_time,
         job_date: j.job_date,
         description: j.description
      }));

    // If first run (no snapshot), baseline it and return
    if (lastSnapshot.length === 0) {
        safeLocalStorage.setItem(snapshotKey, JSON.stringify(minimalSnapshot));
        return;
    }

    let newNotifs: typeof notifications = [];
    const now = new Date();
    const timeString = now.toLocaleDateString() + ' ' + now.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});

    jobs.forEach(currentJob => {
        // Only track jobs requested by current user
        if (currentJob.requester_id !== currentUser.employee_id) return;

        const previousJob = lastSnapshot.find(j => j.id === currentJob.id);
        
        // Skip if new job (creation) or not found in previous
        if (!previousJob) return;

        // 1. Status Change (Approve/Reject)
        if (currentJob.status !== previousJob.status) {
            if (currentJob.status === JobStatus.ACTIVE) {
                newNotifs.push({
                    id: `status-${currentJob.id}-${Date.now()}`,
                    text: `Job ${currentJob.id} has been APPROVED by Admin.`,
                    time: timeString,
                    read: false,
                    type: 'success'
                });
            } else if (currentJob.status === JobStatus.REJECTED) {
                newNotifs.push({
                    id: `status-${currentJob.id}-${Date.now()}`,
                    text: `Job ${currentJob.id} was REJECTED by Admin.`,
                    time: timeString,
                    read: false,
                    type: 'error'
                });
            }
        }

        // 2. Allocation Changes (Team Leader, Crew, Vehicle)
        if (currentJob.team_leader !== previousJob.team_leader && currentJob.team_leader) {
             newNotifs.push({
                id: `tl-${currentJob.id}-${Date.now()}`,
                text: `Admin assigned Team Leader: ${currentJob.team_leader} to Job ${currentJob.id}.`,
                time: timeString,
                read: false,
                type: 'info'
            });
        }

        const prevVehicles = Array.isArray(previousJob.vehicles) ? previousJob.vehicles : [];
        const currVehicles = Array.isArray(currentJob.vehicles) ? currentJob.vehicles : [];
        
        if (JSON.stringify([...prevVehicles].sort()) !== JSON.stringify([...currVehicles].sort()) && currVehicles.length > 0) {
             newNotifs.push({
                id: `veh-${currentJob.id}-${Date.now()}`,
                text: `Vehicles updated for Job ${currentJob.id}: ${currVehicles.join(', ')}.`,
                time: timeString,
                read: false,
                type: 'info'
            });
        }

        const prevCrew = Array.isArray(previousJob.writer_crew) ? previousJob.writer_crew : [];
        const currCrew = Array.isArray(currentJob.writer_crew) ? currentJob.writer_crew : [];
        
        if (JSON.stringify([...prevCrew].sort()) !== JSON.stringify([...currCrew].sort()) && currCrew.length > 0) {
             newNotifs.push({
                id: `crew-${currentJob.id}-${Date.now()}`,
                text: `Crew members updated for Job ${currentJob.id}.`,
                time: timeString,
                read: false,
                type: 'info'
            });
        }

        // 3. Details Changes (Time, Date, Notes)
        if (currentJob.job_time !== previousJob.job_time) {
             newNotifs.push({
                id: `time-${currentJob.id}-${Date.now()}`,
                text: `Time changed for Job ${currentJob.id}: ${previousJob.job_time} → ${currentJob.job_time}.`,
                time: timeString,
                read: false,
                type: 'warning'
            });
        }

        if (currentJob.job_date !== previousJob.job_date) {
             newNotifs.push({
                id: `date-${currentJob.id}-${Date.now()}`,
                text: `Date changed for Job ${currentJob.id}: ${previousJob.job_date} → ${currentJob.job_date}.`,
                time: timeString,
                read: false,
                type: 'warning'
            });
        }

        if (currentJob.description !== previousJob.description) {
             newNotifs.push({
                id: `desc-${currentJob.id}-${Date.now()}`,
                text: `Notes updated for Job ${currentJob.id}.`,
                time: timeString,
                read: false,
                type: 'info'
            });
        }
    });

    if (newNotifs.length > 0) {
        setNotifications(prev => {
            const updated = [...newNotifs, ...prev];
            // Persist to local storage
            safeLocalStorage.setItem(`notifications_${currentUser.employee_id}`, JSON.stringify(updated));
            return updated;
        });
    }

    // Update snapshot for next diff with our light weight minimal model
    safeLocalStorage.setItem(snapshotKey, JSON.stringify(minimalSnapshot));

  }, [jobs, currentUser]);

  const handleToggleNotif = () => {
    if (!isNotifOpen) {
      // Mark all as read when opening
      setNotifications(prev => {
          const updated = prev.map(n => ({...n, read: true}));
          safeLocalStorage.setItem(`notifications_${currentUser?.employee_id}`, JSON.stringify(updated));
          return updated;
      });
    }
    setIsNotifOpen(!isNotifOpen);
  };

  const unreadCount = notifications ? notifications.filter(n => !n.read).length : 0;

  // Helper for safe Supabase operations — strips ONLY specific missing columns reported by PostgREST
  // and caches known missing columns per session to avoid redundant failed round-trips
  const updateJobInSupabase = async (jobId: string, payload: any) => {
    const { day_dates, ...initialPayload } = payload;
    let currentPayload: Record<string, any> = {};
    Object.entries(initialPayload).forEach(([k, v]) => {
      if (!missingJobColumnsRef.current.has(k)) {
        currentPayload[k] = v;
      }
    });
    let lastError: any = null;

    for (let attempt = 0; attempt < 8; attempt++) {
      const { data, error } = await supabase
        .from('jobs')
        .update(currentPayload)
        .eq('id', jobId)
        .select('id, team_leader, writer_crew, vehicles, truck_qty');
      if (!error) return { error: null, data };
      lastError = error;

      const missingCol = extractMissingColumn(error.message);
      if (missingCol && missingCol in currentPayload) {
        missingJobColumnsRef.current.add(missingCol);
        console.warn(`Supabase jobs.update skipped missing column "${missingCol}"`);
        const { [missingCol]: _omitted, ...nextPayload } = currentPayload;
        currentPayload = nextPayload;
        continue;
      }

      // Generic fallback if a 42703 column error didn't match standard pattern
      if (error.code === '42703' || error.message?.toLowerCase().includes('column')) {
        const optionalMetaCols = ['last_edited_by', 'last_edited_at', 'is_confirmed', 'truck_qty', 'sunday_handling'];
        const colToDrop = optionalMetaCols.find(c => c in currentPayload && error.message?.includes(c))
          || optionalMetaCols.find(c => c in currentPayload);
        if (colToDrop) {
          missingJobColumnsRef.current.add(colToDrop);
          const { [colToDrop]: _omitted, ...nextPayload } = currentPayload;
          currentPayload = nextPayload;
          continue;
        }
      }
      break;
    }
    return { error: lastError, data: null };
  };

  const insertJobsInSupabase = async (jobsToInsert: Job[]) => {
    const currentBranch = activeBranch || 'UAE';
    let currentRows: Record<string, any>[] = jobsToInsert.map(({ day_dates, ...j }: any) => {
      const row: Record<string, any> = {
        ...j,
        branch: j.branch || currentBranch
      };
      missingJobColumnsRef.current.forEach(col => {
        delete row[col];
      });
      return row;
    });
    let lastError: any = null;

    for (let attempt = 0; attempt < 8; attempt++) {
      const { error } = await supabase.from('jobs').insert(currentRows);
      if (!error) return { error: null };
      lastError = error;

      const missingCol = extractMissingColumn(error.message);
      if (missingCol && currentRows.some(r => missingCol in r)) {
        missingJobColumnsRef.current.add(missingCol);
        console.warn(`Supabase jobs.insert skipped missing column "${missingCol}"`);
        currentRows = currentRows.map(({ [missingCol]: _omitted, ...rest }) => rest);
        continue;
      }

      if (error.code === '42703' || error.message?.toLowerCase().includes('column')) {
        const optionalMetaCols = ['last_edited_by', 'last_edited_at', 'is_confirmed', 'truck_qty', 'sunday_handling', 'branch'];
        const colToDrop = optionalMetaCols.find(c => currentRows.some(r => c in r) && error.message?.includes(c))
          || optionalMetaCols.find(c => currentRows.some(r => c in r));
        if (colToDrop) {
          missingJobColumnsRef.current.add(colToDrop);
          currentRows = currentRows.map(({ [colToDrop]: _omitted, ...rest }) => rest);
          continue;
        }
      }
      break;
    }
    return { error: lastError };
  };

  // Data Mutation Handlers
  const handleUpdateJob = (updatedJob: Job) => {
    setJobs(prevJobs => prevJobs.map(j => j.id === updatedJob.id ? updatedJob : j));
  };

  const handleAddSurvey = async (survey: Omit<Survey, 'id' | 'created_at' | 'created_by_id'>) => {
    const currentBranch = activeBranch || 'UAE';
    const newSurvey: Survey = {
      ...survey,
      branch: currentBranch,
      id: `SRV-${Date.now()}`,
      created_by_id: currentUser?.id || 'unknown',
      created_at: Date.now()
    };
    
    // Save to local storage for offline-first and schema flexibility
    if (newSurvey.lost_reason) {
      safeLocalStorage.setItem(`survey_lost_reason_${newSurvey.id}`, newSurvey.lost_reason);
    }

    let { error } = await supabase.from('surveys').insert([newSurvey]);
    if (error && (error.message.includes('lost_reason') || error.message.includes('column'))) {
      const { lost_reason, ...fallbackSurvey } = newSurvey;
      const { error: retryError } = await supabase.from('surveys').insert([fallbackSurvey]);
      error = retryError;
    }

    if (error) {
      console.error('Error adding survey:', error.message);
      addNotification(`Error adding survey: ${error.message}`, 'error');
      alert(`Error adding survey: ${error.message}`);
      throw error;
    } else {
      addNotification('Survey booked successfully');
      await logActivity('CREATE', 'Survey Tracker', newSurvey.id, `Booked new survey #${newSurvey.id} for client "${newSurvey.shipper_name}" (${newSurvey.survey_type})`, newSurvey.shipper_name, null, newSurvey);
      fetchSurveys();
    }
  };

  const handleUpdateSurvey = async (survey: Survey) => {
    if (survey.lost_reason) {
      safeLocalStorage.setItem(`survey_lost_reason_${survey.id}`, survey.lost_reason);
    } else {
      safeLocalStorage.removeItem(`survey_lost_reason_${survey.id}`);
    }

    let { error } = await supabase.from('surveys').update(survey).eq('id', survey.id);
    if (error && (error.message.includes('lost_reason') || error.message.includes('column'))) {
      const { lost_reason, ...fallbackSurvey } = survey;
      const { error: retryError } = await supabase.from('surveys').update(fallbackSurvey).eq('id', survey.id);
      error = retryError;
    }

    if (error) {
      console.error('Error updating survey:', error.message);
      addNotification(`Error updating survey: ${error.message}`, 'error');
      alert(`Error updating survey: ${error.message}`);
      throw error;
    } else {
      addNotification('Survey updated successfully');
      await logActivity('EDIT', 'Survey Tracker', survey.id, `Updated survey #${survey.id} for "${survey.shipper_name}" (Status: ${survey.status})`, survey.shipper_name, null, survey);
      fetchSurveys();
    }
  };

  const handleDeleteSurvey = async (id: string) => {
    const targetSurvey = surveys.find(s => s.id === id);
    const { error } = await supabase.from('surveys').delete().eq('id', id);
    if (error) {
      console.error('Error deleting survey:', error.message);
      addNotification(`Error deleting survey: ${error.message}`, 'error');
      alert(`Error deleting survey: ${error.message}`);
      throw error;
    } else {
      addNotification('Survey deleted successfully');
      await logActivity('DELETE', 'Survey Tracker', id, `Deleted survey record #${id} (Client: ${targetSurvey?.shipper_name || 'N/A'})`, targetSurvey?.shipper_name, targetSurvey);
      fetchSurveys();
    }
  };

  const handleUpdateJobConfirmation = async (jobId: string, isConfirmed: boolean) => {
    const targetJob = jobs.find(j => j.id === jobId);
    if (!targetJob) return;

    if (!currentUser) {
       addNotification('You must be logged in to update confirmation status.', 'error');
       return;
    }

    // 1. Update localStorage
    safeLocalStorage.setItem(`job_confirmed_${jobId}`, isConfirmed ? 'true' : 'false');

    // 2. Update React State
    setJobs(prevJobs => prevJobs.map(j => j.id === jobId ? { ...j, is_confirmed: isConfirmed } : j));

    // 3. Update Supabase
    const { error } = await updateJobInSupabase(jobId, { is_confirmed: isConfirmed });
    if (error) {
       console.log("Supabase confirm sync skipped (possible column mismatch):", error.message);
    }
    await logActivity('STATUS_CHANGE', 'Job Schedule', jobId, `Marked job #${jobId} as ${isConfirmed ? 'Confirmed' : 'Not Confirmed'}`, targetJob.shipper_name, targetJob, { is_confirmed: isConfirmed });
    addNotification(`Job ${jobId} marked as ${isConfirmed ? 'Confirmed' : 'Not Confirmed'}.`, 'success');
  };

  const generateUnderTheHoodId = (baseId: string, dayNum: number, existingJobs: Job[], batchJobs: Job[]): string => {
    const targetId = dayNum === 1 ? baseId : `${baseId}#day${dayNum}`;
    let uniqueId = targetId;
    let counter = 1;
    while (
      existingJobs.some(j => j.id === uniqueId) || 
      batchJobs.some(j => j.id === uniqueId)
    ) {
      uniqueId = `${targetId}-${counter}`;
      counter++;
    }
    return uniqueId;
  };

  const handleEditJob = async (job: Job, oldId?: string) => {
    if (!currentUser) return;
    lastMutationAtRef.current = Date.now();
    
    const targetId = oldId || job.id;
    const oldJob = jobs.find(j => j.id === targetId);
    const currentBranch = activeBranch || 'UAE';
    
    let currentTargetId = targetId;
    const oldCleanNo = getCleanJobNo(targetId);
    const newCleanNo = getCleanJobNo(job.id);
    const isJobNumberEdited = oldCleanNo && newCleanNo && oldCleanNo !== newCleanNo;
    const targetSubMatch = targetId.match(/#sub\d+/);
    const targetSubTag = targetSubMatch ? targetSubMatch[0] : '';

    const isSameCategory = (j: Job) => {
      const refJob = oldJob || job;
      return (
        Boolean(j.is_warehouse_activity) === Boolean(refJob.is_warehouse_activity) &&
        Boolean(j.is_transporter) === Boolean(refJob.is_transporter) &&
        Boolean(j.is_import_clearance) === Boolean(refJob.is_import_clearance)
      );
    };

    const isTargetMulti = isMultiDayJob(oldJob || job) || (job.duration || 1) > 1 || targetId.includes('#day');
    const isMultiDay = isJobNumberEdited && ((oldJob?.duration && oldJob.duration > 1) || 
                       jobs.filter(j => getCleanJobNo(j.id) === oldCleanNo && isSameCategory(j)).length > 1);

    const duration = job.duration || 1;

    // 1. Compute dates first so they are available for target ID calculations
    let computedDates: string[] = [];
    if (duration === 1) {
      computedDates = [job.job_date || getUAEToday()];
    } else if (job.day_dates && job.day_dates.length === duration && (!job.job_date || job.day_dates[0] === job.job_date)) {
      computedDates = job.day_dates;
    } else {
      let currentDateObj = new Date(`${job.job_date || getUAEToday()}T00:00:00Z`);
      let daysScheduled = 0;
      while (daysScheduled < duration) {
        const isSunday = currentDateObj.getUTCDay() === 0;
        if (isSunday && job.sunday_handling !== 'Include') {
          currentDateObj.setUTCDate(currentDateObj.getUTCDate() + 1);
          continue;
        }
        computedDates.push(currentDateObj.toISOString().split('T')[0]);
        daysScheduled++;
        currentDateObj.setUTCDate(currentDateObj.getUTCDate() + 1);
      }
    }

    let relatedJobs: Job[] = [];
    if (isTargetMulti) {
      relatedJobs = jobs.filter(j => {
        if (getCleanJobNo(j.id) !== oldCleanNo) return false;
        if (!isSameCategory(j)) return false;
        if (targetSubTag) {
          return j.id.includes(targetSubTag);
        }
        return !j.id.includes('#sub');
      });
    } else if (oldJob) {
      relatedJobs = [oldJob];
    }

    // Protect historical records: non-Admin users cannot move or remove jobs whose date is already in the past.
    const isFullAdmin = currentUser.role === UserRole.ADMIN;
    const todayStr = getUAEToday();
    if (!isFullAdmin) {
      const targetDayNumCheck = getJobDayNumber(targetId);
      const proposedTargetDate = (duration > 1 && computedDates[targetDayNumCheck - 1])
        ? computedDates[targetDayNumCheck - 1]
        : (job.job_date || computedDates[0]);

      const blockedPastMoves: string[] = [];
      for (const rJob of relatedJobs) {
        if (!rJob.job_date || rJob.job_date >= todayStr) continue;
        if (isTargetMulti && duration > 1) {
          const dayNum = getJobDayNumber(rJob.id);
          const plannedDate = computedDates[dayNum - 1];
          if (!plannedDate || plannedDate !== rJob.job_date) {
            blockedPastMoves.push(`${getCleanJobNo(rJob.id)} (${rJob.job_date})`);
          }
        } else if (rJob.id === targetId) {
          if (proposedTargetDate !== rJob.job_date) {
            blockedPastMoves.push(`${getCleanJobNo(rJob.id)} (${rJob.job_date})`);
          }
        } else {
          blockedPastMoves.push(`${getCleanJobNo(rJob.id)} (${rJob.job_date})`);
        }
      }

      if (blockedPastMoves.length > 0) {
        addNotification(
          `Past completed job dates are locked (${blockedPastMoves[0]}) and cannot be moved or removed. Please create a new schedule instead, or ask an Admin.`,
          'error'
        );
        return;
      }
    }

    if (isJobNumberEdited) {
      if (isMultiDay) {
        // Multi-day job: Edit the IDs of all related days
        for (const rJob of relatedJobs) {
          const dayNum = getJobDayNumber(rJob.id);
          const baseTag = dayNum === 1 ? newCleanNo : `${newCleanNo}#day${dayNum}`;
          let newDayId = baseTag;
          if (jobs.some(j => j.id === newDayId && j.id !== rJob.id)) {
            let subCounter = 1;
            while (jobs.some(j => j.id === `${baseTag}#sub${subCounter}` && j.id !== rJob.id)) {
              subCounter++;
            }
            newDayId = `${baseTag}#sub${subCounter}`;
          }
          
          // 1. Update primary key in 'jobs' first (checked!)
          const { error: pkErr } = await supabase.from('jobs').update({ id: newDayId, title: newCleanNo }).eq('id', rJob.id);
          if (pkErr) {
            alert(`Could not rename job #${rJob.id} to #${newDayId}: ${pkErr.message}`);
            return;
          }

          // 2. Update referencing tables using real table names
          await supabase.from('job_cost_sheets').update({ job_id: newDayId }).eq('job_id', rJob.id);
          await supabase.from('inventory_consumption').update({ job_id: newDayId }).eq('job_id', rJob.id);
          
          if (rJob.id === targetId) {
            currentTargetId = newDayId;
          }
        }
      } else {
        // Single-day job: Only update this specific job's ID
        let newDayId = newCleanNo;
        if (jobs.some(j => j.id === newDayId && j.id !== targetId)) {
          let subCounter = 1;
          while (jobs.some(j => j.id === `${newCleanNo}#sub${subCounter}` && j.id !== targetId)) {
            subCounter++;
          }
          newDayId = `${newCleanNo}#sub${subCounter}`;
        }
        
        // 1. Update primary key in 'jobs' first (checked!)
        const { error: pkErr } = await supabase.from('jobs').update({ id: newDayId, title: newCleanNo }).eq('id', targetId);
        if (pkErr) {
          alert(`Could not rename job #${targetId} to #${newDayId}: ${pkErr.message}`);
          return;
        }

        // 2. Update referencing tables using real table names
        await supabase.from('job_cost_sheets').update({ job_id: newDayId }).eq('job_id', targetId);
        await supabase.from('inventory_consumption').update({ job_id: newDayId }).eq('job_id', targetId);
        
        currentTargetId = newDayId;
      }
    }

    // Since we know the day number of the current target job, get its correct date from computedDates
    const targetDayNumber = getJobDayNumber(currentTargetId);
    const correctTargetDate = (duration > 1 && computedDates[targetDayNumber - 1]) 
      ? computedDates[targetDayNumber - 1] 
      : (job.job_date || computedDates[0]);

    const normalizedTargetCrew = Array.from(new Set((job.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean)));
    const normalizedTargetVehicles = Array.from(new Set((job.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean)));
    const normalizedTargetTL = normalizeResourceName(job.team_leader);
    const effectiveBranch = job.branch || oldJob?.branch || currentBranch;
    // Regular Job Schedule edits (ScheduleView Edit Modal) do NOT edit crew/TL/vehicles.
    // Never send stale allocation fields during standard Job Schedule edits so concurrent Ops Admin allocations can never be wiped!
    const editsAllocationFields = Boolean(job.is_warehouse_activity || oldJob?.is_warehouse_activity || job.is_transporter || oldJob?.is_transporter);

    const updateData: any = {
        title: newCleanNo || currentTargetId,
        branch: effectiveBranch,
        shipper_name: job.shipper_name,
        shipper_phone: job.shipper_phone,
        client_email: job.client_email,
        location: job.location,
        shipment_details: job.shipment_details,
        description: job.description,
        priority: job.priority,
        loading_type: job.loading_type,
        volume_cbm: job.volume_cbm,
        job_time: job.job_time,
        job_date: correctTargetDate, 
        duration: duration,
        special_requests: job.special_requests,
        shuttle: job.shuttle,
        long_carry: job.long_carry,
        activity_name: job.activity_name,
        last_edited_by: currentUser?.name || 'Unknown',
        last_edited_at: Date.now()
    };

    if (editsAllocationFields) {
      updateData.team_leader = normalizedTargetTL;
      updateData.writer_crew = normalizedTargetCrew;
      updateData.vehicles = normalizedTargetVehicles;
      updateData.vehicle = normalizedTargetVehicles.join(', ');
    }

    const { error } = await updateJobInSupabase(currentTargetId, updateData);

    if (error) {
        alert(`Error updating job: ${error.message}`);
        return;
    }

    const jobsToCreate: Job[] = [];
    const jobsToUpdate: Job[] = [];
    const matchedJobIds = new Set<string>();

    // Mark currentTargetId as matched since we updated it above
    matchedJobIds.add(currentTargetId);
    const oldTargetJob = relatedJobs.find(j => j.id === targetId);
    if (oldTargetJob) {
      matchedJobIds.add(oldTargetJob.id);
    }

    const effectiveSubMatch = currentTargetId.match(/#sub\d+/);
    const effectiveSubTag = effectiveSubMatch ? effectiveSubMatch[0] : targetSubTag;

    for (let index = 0; index < duration; index++) {
      const dayNum = index + 1;
      const targetDate = computedDates[index];
      const currentDateObj = new Date(`${targetDate}T00:00:00Z`);
      const isSunday = currentDateObj.getUTCDay() === 0;

      // Skip the targetId since it was updated directly above
      if (dayNum === targetDayNumber) {
        continue;
      }

      // Find existing job for this day, preferring correct day number match, then falling back to targetDate
      let existingJob = relatedJobs.find(j => !matchedJobIds.has(j.id) && getJobDayNumber(j.id) === dayNum);
      if (!existingJob) {
        existingJob = relatedJobs.find(j => !matchedJobIds.has(j.id) && j.job_date === targetDate);
      }

      if (existingJob) {
        const prevExistingId = existingJob.id;
        const existingSubMatch = prevExistingId.match(/#sub\d+/);
        const siblingSubTag = existingSubMatch ? existingSubMatch[0] : effectiveSubTag;
        const correctDayId = dayNum === 1 ? `${newCleanNo}${siblingSubTag}` : `${newCleanNo}#day${dayNum}${siblingSubTag}`;

        // If the ID actually needs to be renamed in Supabase (e.g., job number edited or corrupted ID)
        if (prevExistingId !== correctDayId) {
          console.log(`Renaming job ID from ${prevExistingId} to ${correctDayId}`);
          
          const { error: sibPkErr } = await supabase.from('jobs').update({ id: correctDayId }).eq('id', prevExistingId);
          if (!sibPkErr) {
            await supabase.from('job_cost_sheets').update({ job_id: correctDayId }).eq('job_id', prevExistingId);
            await supabase.from('inventory_consumption').update({ job_id: correctDayId }).eq('job_id', prevExistingId);
            existingJob = { ...existingJob, id: correctDayId };
          } else {
            console.warn(`Skipped renaming sibling job ${prevExistingId} -> ${correctDayId}:`, sibPkErr.message);
          }
        }

        matchedJobIds.add(existingJob.id);
        matchedJobIds.add(prevExistingId);

        // Preserve each sibling day's own crew/TL/vehicles strictly!
        // Standard Job Schedule edits never modify allocation fields — never copy another day's crew onto a sibling day.
        const existingTL = normalizeResourceName(existingJob.team_leader);
        const existingCrew = (existingJob.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean);
        const existingVehicles = (existingJob.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean);

        const preservedTL = editsAllocationFields ? (existingTL || normalizedTargetTL) : existingTL;
        const preservedCrew = editsAllocationFields ? (existingCrew.length > 0 ? existingCrew : normalizedTargetCrew) : existingCrew;
        const preservedVehicles = editsAllocationFields ? (existingVehicles.length > 0 ? existingVehicles : normalizedTargetVehicles) : existingVehicles;
        const preservedStatus = existingJob.status || (isSunday && currentUser.role !== UserRole.ADMIN ? JobStatus.PENDING_ADD : JobStatus.ACTIVE);

        jobsToUpdate.push({
          ...existingJob,
          id: existingJob.id,
          title: newCleanNo || existingJob.id,
          branch: effectiveBranch,
          shipper_name: job.shipper_name,
          shipper_phone: job.shipper_phone,
          client_email: job.client_email,
          location: job.location,
          shipment_details: job.shipment_details,
          description: job.description,
          priority: job.priority,
          loading_type: job.loading_type,
          volume_cbm: job.volume_cbm,
          job_time: job.job_time,
          job_date: targetDate,
          duration: duration,
          special_requests: job.special_requests,
          shuttle: job.shuttle,
          long_carry: job.long_carry,
          team_leader: preservedTL,
          writer_crew: preservedCrew,
          vehicles: preservedVehicles,
          vehicle: preservedVehicles.join(', '),
          truck_qty: existingJob.truck_qty ?? job.truck_qty,
          activity_name: job.activity_name,
          status: preservedStatus,
          last_edited_by: currentUser?.name || 'Unknown',
          last_edited_at: Date.now()
        });
      } else {
        const uniqueId = dayNum === 1 ? `${newCleanNo}${effectiveSubTag}` : `${newCleanNo}#day${dayNum}${effectiveSubTag}`;
        jobsToCreate.push({
          ...job,
          id: uniqueId,
          branch: effectiveBranch,
          title: newCleanNo || uniqueId,
          team_leader: normalizedTargetTL,
          writer_crew: normalizedTargetCrew,
          vehicles: normalizedTargetVehicles,
          vehicle: normalizedTargetVehicles.join(', '),
          job_date: targetDate,
          duration: duration,
          status: isSunday 
            ? (currentUser.role === UserRole.ADMIN ? JobStatus.ACTIVE : JobStatus.PENDING_ADD) 
            : (job.status || (currentUser.role === UserRole.ADMIN ? JobStatus.ACTIVE : JobStatus.PENDING_ADD)),
          created_at: Date.now(),
          last_edited_by: currentUser?.name || 'Unknown',
          last_edited_at: Date.now()
        } as Job);
      }
    }

    // SAFE MULTI-DAY DURATION HANDLING & INTEGRITY SAFEGUARD
    // NEVER silently delete unmatched sibling jobs when editing a day or when duration is unchanged!
    // Only remove excess segments if:
    // 1) The multi-day chain's duration was explicitly shortened (new duration < old duration), AND
    // 2) The unmatched job is strictly an excess day segment (e.g. dayNum > duration) of this exact clean job chain.
    const oldChainDuration = oldJob?.duration || relatedJobs.length || 1;
    const isDurationShortened = duration < oldChainDuration;
    const excessDaysToRemove: Job[] = isDurationShortened
      ? relatedJobs.filter(j => {
          const dayNum = getJobDayNumber(j.id);
          const isExactChild =
            j.id === `${oldCleanNo}#day${dayNum}${targetSubTag}` ||
            j.id === `${newCleanNo}#day${dayNum}${effectiveSubTag}` ||
            j.id === `${oldCleanNo}#day${dayNum}` ||
            j.id === `${newCleanNo}#day${dayNum}`;
          return isExactChild && dayNum > duration && !matchedJobIds.has(j.id);
        })
      : [];

    for (const j of excessDaysToRemove) {
      console.log(`Safely archiving and removing shortened multi-day job segment ID: ${j.id}`);
      // 1. Archive to deleted jobs backup
      try {
        const savedArchive = safeLocalStorage.getItem(`writer_deleted_jobs_archive_${currentBranch}`);
        let archive: any[] = [];
        try { archive = JSON.parse(savedArchive || '[]'); } catch (_) {}
        archive.push({
          ...j,
          deleted_at: Date.now(),
          deleted_by: currentUser.name,
          source: 'Multi-Day Duration Reduction',
          reason: `Job duration reduced from ${oldChainDuration} to ${duration} day(s)`
        });
        safeLocalStorage.setItem(`writer_deleted_jobs_archive_${currentBranch}`, JSON.stringify(archive.slice(-200)));
      } catch (err) {
        console.error("Archive error:", err);
      }

      // 2. Log explicit deletion in audit trail
      await logActivity(
        'DELETE',
        'Job Schedule',
        j.id,
        `Removed multi-day segment #${j.id} for shipper "${j.shipper_name}" due to duration shortened from ${oldChainDuration} to ${duration} day(s)`,
        j.shipper_name,
        j,
        null,
        currentUser,
        `Multi-day duration shortened from ${oldChainDuration} to ${duration} day(s) by ${currentUser.name}`,
        `Segment #${j.id} (Day ${getJobDayNumber(j.id)}) archived in backup and removed from active schedule`
      );

      // 3. Delete from Supabase
      await supabase.from('jobs').delete().eq('id', j.id);
    }

    if (jobsToUpdate.length > 0) {
      for (const updateJob of jobsToUpdate) {
        const updatePayload: any = {
          title: updateJob.title,
          shipper_name: updateJob.shipper_name,
          shipper_phone: updateJob.shipper_phone,
          client_email: updateJob.client_email,
          location: updateJob.location,
          shipment_details: updateJob.shipment_details,
          description: updateJob.description,
          priority: updateJob.priority,
          loading_type: updateJob.loading_type,
          volume_cbm: updateJob.volume_cbm,
          job_time: updateJob.job_time,
          job_date: updateJob.job_date,
          duration: updateJob.duration,
          special_requests: updateJob.special_requests,
          shuttle: updateJob.shuttle,
          long_carry: updateJob.long_carry,
          activity_name: updateJob.activity_name,
          status: updateJob.status,
          branch: updateJob.branch || effectiveBranch,
          last_edited_by: updateJob.last_edited_by,
          last_edited_at: updateJob.last_edited_at
        };
        if (editsAllocationFields) {
          updatePayload.team_leader = updateJob.team_leader;
          updatePayload.writer_crew = updateJob.writer_crew;
          updatePayload.vehicles = updateJob.vehicles;
          updatePayload.vehicle = updateJob.vehicle;
          updatePayload.truck_qty = updateJob.truck_qty !== undefined ? updateJob.truck_qty : 1;
        }
        await updateJobInSupabase(updateJob.id, updatePayload);
      }
    }

    if (jobsToCreate.length > 0) {
      await insertJobsInSupabase(jobsToCreate);
    }

    lastMutationAtRef.current = Date.now();

    // Optimistic update of local jobs state (remove if moved to another branch)
    setJobs(prevJobs => {
      let next = prevJobs.filter(j => !excessDaysToRemove.some(u => u.id === j.id));
      next = next.map(j => {
        if (j.id === targetId || j.id === currentTargetId) {
          return { ...j, ...updateData, id: currentTargetId, branch: effectiveBranch };
        }
        const updated = jobsToUpdate.find(u => u.id === j.id);
        if (updated) {
          return { ...j, ...updated, branch: effectiveBranch };
        }
        return j;
      }).filter(j => (j.branch || 'UAE') === currentBranch);
      if (jobsToCreate.length > 0) {
        const sameBranchCreated = jobsToCreate.filter(j => (j.branch || 'UAE') === currentBranch);
        next = [...next, ...sameBranchCreated];
      }
      return next;
    });

    const isWarehouse = job.is_warehouse_activity || oldJob?.is_warehouse_activity;
    const entityType: EntityType = isWarehouse ? 'Warehouse Activity' : 'Job Schedule';
    const actionDesc = isWarehouse
      ? `Updated warehouse activity #${currentTargetId} ("${job.activity_name || job.shipper_name}") for date ${job.job_date}`
      : `Updated job schedule #${currentTargetId} for shipper "${job.shipper_name}"`;

    // Compute concrete field diffs and reasons for audit log
    // When standard Job Schedule details are edited (!editsAllocationFields), allocation fields are never mutated
    const effectiveLoggedJob: Job = editsAllocationFields
      ? job
      : {
          ...job,
          team_leader: oldJob?.team_leader ?? job.team_leader,
          writer_crew: oldJob?.writer_crew ?? job.writer_crew,
          vehicles: oldJob?.vehicles ?? job.vehicles,
          vehicle: oldJob?.vehicle ?? job.vehicle,
          truck_qty: oldJob?.truck_qty ?? job.truck_qty
        };

    const changes: string[] = [];
    if (oldJob) {
      if (oldJob.job_date !== effectiveLoggedJob.job_date) changes.push(`Date: ${oldJob.job_date} → ${effectiveLoggedJob.job_date}`);
      if ((oldJob.branch || 'UAE') !== effectiveBranch) changes.push(`Branch: ${oldJob.branch || 'UAE'} → ${effectiveBranch}`);
      if (editsAllocationFields) {
        if (oldJob.team_leader !== effectiveLoggedJob.team_leader) changes.push(`Team Leader: ${oldJob.team_leader || 'None'} → ${effectiveLoggedJob.team_leader || 'None'}`);
        if (JSON.stringify(oldJob.vehicles || []) !== JSON.stringify(effectiveLoggedJob.vehicles || [])) {
          changes.push(`Vehicles: [${(oldJob.vehicles || []).join(', ')}] → [${(effectiveLoggedJob.vehicles || []).join(', ')}]`);
        }
        if (JSON.stringify(oldJob.writer_crew || []) !== JSON.stringify(effectiveLoggedJob.writer_crew || [])) {
          changes.push(`Crew: ${(oldJob.writer_crew || []).length} → ${(effectiveLoggedJob.writer_crew || []).length} members`);
        }
      }
      if (oldJob.volume_cbm !== effectiveLoggedJob.volume_cbm) changes.push(`Volume: ${oldJob.volume_cbm ?? 0} CBM → ${effectiveLoggedJob.volume_cbm ?? 0} CBM`);
      if (oldJob.duration !== effectiveLoggedJob.duration) changes.push(`Duration: ${oldJob.duration || 1}d → ${effectiveLoggedJob.duration || 1}d`);
      if (oldJob.shipper_phone !== effectiveLoggedJob.shipper_phone) changes.push(`Shipper contact updated`);
      if (oldJob.location !== effectiveLoggedJob.location) changes.push(`Location: "${oldJob.location || ''}" → "${effectiveLoggedJob.location || ''}"`);
      if (oldJob.status !== effectiveLoggedJob.status) changes.push(`Status: ${oldJob.status} → ${effectiveLoggedJob.status}`);
    }
    const affectedSummary = changes.length > 0 ? changes.join(' | ') : 'Job operational specifications updated';
    const reasonDesc = changes.some(c => c.startsWith('Date:')) 
      ? `Operational date rescheduled by ${currentUser.name}`
      : changes.some(c => c.startsWith('Team Leader:') || c.startsWith('Vehicles:') || c.startsWith('Crew:'))
      ? `Fleet & crew allocation adjustment by ${currentUser.name}`
      : `Job schedule modified by ${currentUser.name}`;

    await logActivity(
      'EDIT',
      entityType,
      currentTargetId,
      actionDesc,
      job.activity_name || job.shipper_name,
      oldJob,
      effectiveLoggedJob,
      currentUser,
      reasonDesc,
      affectedSummary
    );

    // Sync local state with authoritative database rows after multi-day/detail edit
    await fetchJobs();
  };

  const handleAddJob = async (job: Partial<Job>) => {
    if (!currentUser) return;
    
    const duration = job.duration && job.duration > 0 ? job.duration : 1;
    let baseDate = job.job_date;
    if (!baseDate) {
        baseDate = getUAEToday();
    }

    const branchPrefix = (job.branch || activeBranch) === 'KSA' ? 'KSA-' : (job.branch || activeBranch) === 'QATAR' ? 'QATAR-' : 'AE-';
    const cleanBaseId = getCleanJobNo(job.id || `${branchPrefix}${Date.now()}`);

    // --- Sunday Handling Detection ---
    let testDate = new Date(`${baseDate}T00:00:00Z`);
    let hasSundayRange = false;
    let daysChecked = 0;
    while (daysChecked < duration) {
        if (testDate.getUTCDay() === 0) {
            hasSundayRange = true;
            break;
        }
        daysChecked++;
        testDate.setUTCDate(testDate.getUTCDate() + 1);
    }

    if (hasSundayRange && !job.sunday_handling) {
        setSundayPrompt({ job, mode: 'add' });
        return;
    }
    // --- End Sunday Handling ---
    
    const dayDatesArray = job.day_dates && job.day_dates.length === duration 
      ? job.day_dates 
      : [];

    let computedDates: string[] = [];
    if (dayDatesArray.length > 0) {
      computedDates = dayDatesArray;
    } else {
      let currentDateObj = new Date(`${baseDate}T00:00:00Z`);
      let daysScheduled = 0;
      while (daysScheduled < duration) {
        const isSunday = currentDateObj.getUTCDay() === 0;
        if (isSunday && job.sunday_handling !== 'Include') {
          currentDateObj.setUTCDate(currentDateObj.getUTCDate() + 1);
          continue;
        }
        computedDates.push(currentDateObj.toISOString().split('T')[0]);
        daysScheduled++;
        currentDateObj.setUTCDate(currentDateObj.getUTCDate() + 1);
      }
    }

    const jobsToCreate: Job[] = [];
    
    for (let index = 0; index < duration; index++) {
        const currentDateStr = computedDates[index];
        const dayNum = index + 1;
        
        let currentDateObj = new Date(`${currentDateStr}T00:00:00Z`);
        const isSunday = currentDateObj.getUTCDay() === 0;

        // Check for holiday logic for this specific date
        if (settings.holidays.includes(currentDateStr)) {
           setShowHolidayAlert(true);
           return; // Abort entire creation
        }

        // Check capacity for this specific date
        if (!job.is_warehouse_activity && !job.is_import_clearance && !job.is_transporter) {
            const limit = settings.daily_job_limits[currentDateStr] ?? 10;
            const currentCount = jobs.filter(j => 
                j.job_date === currentDateStr && 
                j.status !== JobStatus.REJECTED &&
                !j.is_warehouse_activity &&
                !j.is_import_clearance &&
                !j.is_transporter
            ).length;
            
            if (currentCount >= limit) {
              alert(`Daily limit of ${limit} reached for ${currentDateStr}. Cannot schedule multi-day job.`);
              return;
            }
        }

        // Generate unique primary key while preserving the user's exact job number (cleanBaseId)
        let uniqueId: string;
        if (duration === 1) {
          if (!jobs.some(j => j.id === cleanBaseId) && !jobsToCreate.some(j => j.id === cleanBaseId)) {
            uniqueId = cleanBaseId;
          } else {
            let subCounter = 1;
            while (
              jobs.some(j => j.id === `${cleanBaseId}#sub${subCounter}`) ||
              jobsToCreate.some(j => j.id === `${cleanBaseId}#sub${subCounter}`)
            ) {
              subCounter++;
            }
            uniqueId = `${cleanBaseId}#sub${subCounter}`;
          }
        } else {
          const baseDayTag = dayNum === 1 ? cleanBaseId : `${cleanBaseId}#day${dayNum}`;
          if (!jobs.some(j => j.id === baseDayTag) && !jobsToCreate.some(j => j.id === baseDayTag)) {
            uniqueId = baseDayTag;
          } else {
            let subCounter = 1;
            while (
              jobs.some(j => j.id === `${baseDayTag}#sub${subCounter}`) ||
              jobsToCreate.some(j => j.id === `${baseDayTag}#sub${subCounter}`)
            ) {
              subCounter++;
            }
            uniqueId = `${baseDayTag}#sub${subCounter}`;
          }
        }

        const vehiclesArray = Array.from(new Set((job.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean)));
        const crewArray = Array.from(new Set((job.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean)));
        const cleanedTL = job.team_leader ? normalizeResourceName(job.team_leader) : job.team_leader;
        const vehicleString = vehiclesArray.length > 0 ? vehiclesArray.join(', ') : (job.vehicle ? normalizeResourceName(job.vehicle) : job.vehicle);

        const newJobEntry: Job = {
          ...job,
          id: uniqueId,
          branch: job.branch || activeBranch || 'UAE',
          title: cleanBaseId,
          status: isSunday 
            ? (currentUser.role === UserRole.ADMIN ? JobStatus.ACTIVE : JobStatus.PENDING_ADD) 
            : (job.status || (currentUser.role === UserRole.ADMIN ? JobStatus.ACTIVE : JobStatus.PENDING_ADD)),
          created_at: Date.now(),
          requester_id: currentUser.employee_id,
          assigned_to: job.assigned_to || 'Unassigned',
          priority: job.priority || 'Standard',
          description: job.description || 'N/A',
          shipment_details: job.shipment_details || 'N/A',
          job_date: currentDateStr,
          is_locked: false,
          team_leader: cleanedTL,
          writer_crew: crewArray,
          vehicles: vehiclesArray,
          vehicle: vehicleString,
          truck_qty: job.truck_qty !== undefined ? job.truck_qty : (vehiclesArray.filter(v => !/bus/i.test(v)).length || 1),
          duration: duration, 
          sunday_handling: job.sunday_handling
        } as Job;

        jobsToCreate.push(newJobEntry);
    }
    
    lastMutationAtRef.current = Date.now();
    // Batch Insert with automatic duplicate retry
    let { error } = await insertJobsInSupabase(jobsToCreate);
    
    if (error && error.code === '23505') {
      const fallbackJobs = jobsToCreate.map((j, i) => ({
        ...j,
        id: `${getCleanJobNo(j.id)}#sub${Date.now()}-${i}`
      }));
      const retryResult = await insertJobsInSupabase(fallbackJobs);
      error = retryResult.error;
      if (!error) {
        jobsToCreate.length = 0;
        jobsToCreate.push(...fallbackJobs);
      }
    }

    if (error) {
      alert(`Error scheduling job: ${error.message}`);
    } else {
      lastMutationAtRef.current = Date.now();
      for (const createdJob of jobsToCreate) {
        const isWarehouse = createdJob.is_warehouse_activity;
        const entityType: EntityType = isWarehouse ? 'Warehouse Activity' : 'Job Schedule';
        const actionDesc = isWarehouse
          ? `Added warehouse activity #${createdJob.id} ("${createdJob.activity_name || createdJob.shipper_name}") for ${createdJob.job_date}`
          : `Created/Requested job schedule #${createdJob.id} for shipper "${createdJob.shipper_name}" (${createdJob.job_date})`;

        await logActivity('CREATE', entityType, createdJob.id, actionDesc, createdJob.activity_name || createdJob.shipper_name, null, createdJob);
      }
      await fetchJobs();
      if (duration > 1) {
        const sundayMsg = job.sunday_handling === 'Include' ? "including Sunday" : "skipping Sunday";
        alert(`Successfully scheduled ${duration} days (${sundayMsg}).`);
      }
    }
  };

  const handleUpdateJobAllocation = async (
    jobId: string,
    allocation: { team_leader: string, vehicles: string[], writer_crew: string[], truck_qty?: number },
    baseline?: { team_leader: string, vehicles: string[], writer_crew: string[] }
  ): Promise<boolean> => {
    const previousJobsSnapshot = jobs;
    const job = jobs.find(j => j.id === jobId);
    let cleanedTeamLeader = normalizeResourceName(allocation.team_leader);
    let cleanedVehicles = Array.from(new Set((allocation.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean)));
    let cleanedCrew = Array.from(new Set((allocation.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean)));

    // 3-WAY CONCURRENT MERGE SAFEGUARD:
    // Fetch live DB row right before writing so if another coordinator added a crew member or vehicle
    // while this user had the modal open, BOTH edits are preserved instead of silently overwriting each other!
    const parseDbArray = (raw: any): string[] => {
      if (Array.isArray(raw)) return raw;
      if (typeof raw === 'string' && raw.trim()) {
        const trimmed = raw.trim();
        if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
          return trimmed.slice(1, -1).split(',').map(s => s.replace(/^"|"$/g, '').trim()).filter(Boolean);
        }
        return trimmed.split(',').map(s => s.trim()).filter(Boolean);
      }
      return [];
    };

    const mergeResourceList = (baseList: string[], liveList: string[], desiredList: string[]): string[] => {
      const baseKeys = new Set(baseList.map(normalizeResourceKey).filter(Boolean));
      const desiredKeys = new Set(desiredList.map(normalizeResourceKey).filter(Boolean));
      // Items explicitly removed by this user (present in baseline, absent in desired)
      const explicitlyRemoved = new Set<string>();
      baseKeys.forEach(k => {
        if (!desiredKeys.has(k)) explicitlyRemoved.add(k);
      });
      // Start with live DB items (preserving concurrent additions by other users) minus explicit removals
      const merged: string[] = [];
      const seen = new Set<string>();
      for (const item of liveList) {
        const norm = normalizeResourceName(item);
        const key = normalizeResourceKey(norm);
        if (!key || explicitlyRemoved.has(key) || seen.has(key)) continue;
        seen.add(key);
        merged.push(norm);
      }
      // Append all desired items (including newly added items by this user)
      for (const item of desiredList) {
        const norm = normalizeResourceName(item);
        const key = normalizeResourceKey(norm);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        merged.push(norm);
      }
      return merged;
    };

    let liveBeforeWrite: { team_leader?: string; writer_crew?: string[]; vehicles?: string[] } | null = null;
    try {
      const { data: liveRow } = await supabase
        .from('jobs')
        .select('team_leader, writer_crew, vehicles, vehicle')
        .eq('id', jobId)
        .maybeSingle();

      if (liveRow) {
        const liveCrew = Array.from(new Set(parseDbArray(liveRow.writer_crew).map(normalizeResourceName).filter(Boolean)));
        const liveVehRaw = Array.isArray(liveRow.vehicles) && liveRow.vehicles.length > 0
          ? liveRow.vehicles
          : parseDbArray(liveRow.vehicle);
        const liveVehicles = Array.from(new Set(liveVehRaw.map(normalizeResourceName).filter(Boolean)));
        const liveTL = normalizeResourceName(liveRow.team_leader);
        liveBeforeWrite = { team_leader: liveTL, writer_crew: liveCrew, vehicles: liveVehicles };

        if (baseline) {
          const baseCrew = Array.from(new Set((baseline.writer_crew || []).map(normalizeResourceName).filter(Boolean)));
          const baseVehicles = Array.from(new Set((baseline.vehicles || []).map(normalizeResourceName).filter(Boolean)));
          const baseTL = normalizeResourceName(baseline.team_leader);

          cleanedCrew = mergeResourceList(baseCrew, liveCrew, cleanedCrew);
          cleanedVehicles = mergeResourceList(baseVehicles, liveVehicles, cleanedVehicles);
          // If this user did NOT touch Team Leader, keep the live DB Team Leader in case another user updated it
          if (normalizeResourceKey(cleanedTeamLeader) === normalizeResourceKey(baseTL) && liveTL !== baseTL) {
            cleanedTeamLeader = liveTL;
          }
        }
      }
    } catch (preflightErr) {
      console.warn('Allocation preflight live check skipped:', preflightErr);
    }

    const computedTruckQty = allocation.truck_qty !== undefined
      ? allocation.truck_qty
      : (job?.truck_qty ?? (cleanedVehicles.filter(v => !/bus/i.test(v)).length || 1));

    const payload = {
      team_leader: cleanedTeamLeader,
      writer_crew: cleanedCrew,
      vehicles: cleanedVehicles, // PERSIST ARRAY
      vehicle: cleanedVehicles.join(', '), // PERSIST LEGACY STRING
      truck_qty: computedTruckQty,
      last_edited_by: currentUser?.name || 'Unknown',
      last_edited_at: Date.now()
    };

    lastMutationAtRef.current = Date.now();
    // Optimistically update local state immediately so 10s poll or instant close never loses changes
    setJobs(prev => prev.map(j => j.id === jobId ? { ...j, ...payload } : j));
    
    const { error, data: updatedRows } = await updateJobInSupabase(jobId, payload);
    if (error) {
      // Revert optimistic state on failure
      setJobs(previousJobsSnapshot);
      addNotification(`Failed to save crew/fleet allocation for ${jobId}: ${error.message}`, 'error');
      alert(`Error saving allocation: ${error.message}`);
      return false;
    } else if (!updatedRows || updatedRows.length === 0) {
      // Safeguard: job row was not matched in DB (e.g., job ID renamed by another user)
      setJobs(previousJobsSnapshot);
      addNotification(`Could not find job #${jobId} in database to save allocation. Refreshing schedule...`, 'warning');
      alert(`Warning: Job #${jobId} was modified or renamed by another user. The schedule has been refreshed — please re-apply your allocation.`);
      await fetchJobs();
      return false;
    } else {
      // POST-WRITE VERIFICATION: confirm Supabase persisted every assigned crew member
      const persistedCrew = Array.from(new Set(parseDbArray(updatedRows[0]?.writer_crew).map(normalizeResourceName).filter(Boolean)));
      const persistedKeys = new Set(persistedCrew.map(normalizeResourceKey));
      const missingAfterWrite = cleanedCrew.filter(c => !persistedKeys.has(normalizeResourceKey(c)));
      if (missingAfterWrite.length > 0) {
        addNotification(`Warning: Database did not confirm crew (${missingAfterWrite.join(', ')}) on #${jobId}. Please retry.`, 'error');
        alert(`Save verification failed for #${jobId}: could not confirm crew [${missingAfterWrite.join(', ')}] in database. Please try saving again.`);
        await fetchJobs();
        return false;
      }

      lastMutationAtRef.current = Date.now();
      const previousForLog = liveBeforeWrite ? { ...(job || {}), ...liveBeforeWrite } : job;
      await logActivity('ALLOCATE', 'Job Schedule', jobId, `Updated team allocation for job #${jobId}: TL=${cleanedTeamLeader || 'None'}, Vehicles=${cleanedVehicles.join(', ') || 'None'} (Truck Qty: ${payload.truck_qty}), Crew=${cleanedCrew.join(', ') || 'None'}`, job?.shipper_name, previousForLog, payload);
      addNotification(`Saved allocation for ${getCleanJobNo(jobId)}: ${cleanedTeamLeader ? `TL ${cleanedTeamLeader}, ` : ''}${cleanedCrew.length} crew member(s).`, 'success');
      await fetchJobs();
      return true;
    }
  };

  const handleUpdateCustomsStatus = async (jobId: string, customs_status: CustomsStatus) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;

    // Create a new history entry
    const newEntry = {
        status: customs_status,
        updated_at: new Date().toISOString(),
        updated_by: currentUser?.name || 'System'
    };
    
    // Append to existing history
    const currentHistory = Array.isArray(job.customs_history) ? job.customs_history : [];
    const updatedHistory = [...currentHistory, newEntry];

    const { error } = await updateJobInSupabase(jobId, { 
        customs_status,
        customs_history: updatedHistory,
        last_edited_by: currentUser?.name || 'Unknown',
        last_edited_at: Date.now()
    });

    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('STATUS_CHANGE', 'Import Clearance', jobId, `Updated customs status for job #${jobId} to ${customs_status}`, job.shipper_name, job, { customs_status });
      await fetchJobs();
    }
  };

  const handleToggleLock = async (jobId: string) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;
    lastMutationAtRef.current = Date.now();
    const newLockState = !job.is_locked;
    const { error } = await updateJobInSupabase(jobId, { is_locked: newLockState });
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity(newLockState ? 'LOCK' : 'UNLOCK', 'Job Schedule', jobId, `${newLockState ? 'Locked' : 'Unlocked'} schedule for job #${jobId}`, job.shipper_name, job, { is_locked: newLockState });
      await fetchJobs();
    }
  };

  const handleDeleteJob = async (jobId: string) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job || !currentUser) return;

    if (job.is_locked && currentUser.role !== UserRole.ADMIN) {
      alert("This job is locked and cannot be removed.");
      return;
    }

    if (currentUser.role === UserRole.ADMIN) {
      // Trigger custom admin confirmation modal
      setDeleteConfirmation({
        jobId,
        title: job.title || `Job ID: ${job.id}`
      });
      setDeleteInputText('');
    } else {
      lastMutationAtRef.current = Date.now();
      const { error } = await updateJobInSupabase(jobId, { 
        status: JobStatus.PENDING_DELETE,
        last_edited_by: currentUser?.name || 'Unknown',
        last_edited_at: Date.now()
      });
      if (error) alert(`Error: ${error.message}`);
      else {
        const isWarehouse = job.is_warehouse_activity;
        const entityType: EntityType = isWarehouse ? 'Warehouse Activity' : 'Job Schedule';
        await logActivity('DELETE', entityType, jobId, `Requested deletion for ${isWarehouse ? 'warehouse activity' : 'job schedule'} #${jobId} (Title: ${job.activity_name || job.shipper_name}) - Pending Approval`, job.activity_name || job.shipper_name, job);
      }
      await fetchJobs();
    }
  };

  const handleConfirmAdminDelete = async () => {
    if (!deleteConfirmation || !currentUser) return;
    if (deleteInputText.trim().toLowerCase() !== 'confirm') {
      alert("Verification mismatch. Please type the word 'Confirm' exactly to proceed with deletion.");
      return;
    }

    const { jobId } = deleteConfirmation;
    const targetJob = jobs.find(j => j.id === jobId);
    const currentBranch = activeBranch || 'UAE';

    // 1. Archive to deleted jobs backup for instant recovery
    if (targetJob) {
      try {
        const savedArchive = safeLocalStorage.getItem(`writer_deleted_jobs_archive_${currentBranch}`);
        let archive: any[] = [];
        try { archive = JSON.parse(savedArchive || '[]'); } catch (_) {}
        archive.push({
          ...targetJob,
          deleted_at: Date.now(),
          deleted_by: currentUser.name,
          source: 'Admin Verified Deletion',
          reason: 'Permanent administrator deletion with confirmation phrase'
        });
        safeLocalStorage.setItem(`writer_deleted_jobs_archive_${currentBranch}`, JSON.stringify(archive.slice(-200)));
      } catch (e) {
        console.error("Archive error:", e);
      }
    }
    
    // 2. Log deletion WITH full previous snapshot BEFORE row deletion from Supabase
    if (targetJob) {
      const isWarehouse = targetJob.is_warehouse_activity;
      const entityType: EntityType = isWarehouse ? 'Warehouse Activity' : 'Job Schedule';
      await logActivity(
        'DELETE',
        entityType,
        jobId,
        `Permanently deleted ${isWarehouse ? 'warehouse activity' : 'job schedule'} #${jobId} (Title: "${targetJob.activity_name || targetJob.shipper_name}", Date: ${targetJob.job_date})`,
        targetJob.activity_name || targetJob.shipper_name,
        targetJob,
        null,
        currentUser,
        `Permanent deletion executed by ${currentUser.name} (${currentUser.role}) with verification phrase`,
        `Job #${jobId} removed from live schedule. Complete snapshot backed up in audit log with 1-click restore.`
      );
    }

    lastMutationAtRef.current = Date.now();
    const { error } = await supabase.from('jobs').delete().eq('id', jobId);
    if (error) {
      alert(`Error: ${error.message}`);
    } else {
      addNotification(`Job "${deleteConfirmation.title}" deleted completely. Snapshot saved in audit log with 1-click restore.`, 'success');
    }
    
    setDeleteConfirmation(null);
    setDeleteInputText('');
    await fetchJobs();
  };

  const handleApproval = async (jobId: string, approved: boolean, allocation?: { team_leader: string, vehicles: string[], writer_crew: string[], truck_qty?: number }) => {
    const job = jobs.find(j => j.id === jobId);
    if (!job) return;
    lastMutationAtRef.current = Date.now();

    if (job.status === JobStatus.PENDING_ADD) {
      const newStatus = approved ? JobStatus.ACTIVE : JobStatus.REJECTED;
      let payload: any = { 
        status: newStatus,
        last_edited_by: currentUser?.name || 'Unknown',
        last_edited_at: Date.now()
      };
      
      if (allocation) {
        const cleanedVehicles = Array.from(new Set((allocation.vehicles || []).map(v => normalizeResourceName(v)).filter(Boolean)));
        const cleanedCrew = Array.from(new Set((allocation.writer_crew || []).map(c => normalizeResourceName(c)).filter(Boolean)));
        const cleanedTL = normalizeResourceName(allocation.team_leader);
        payload = {
          ...payload,
          team_leader: cleanedTL,
          writer_crew: cleanedCrew,
          vehicles: cleanedVehicles, // PERSIST ARRAY
          vehicle: cleanedVehicles.join(', '), // PERSIST LEGACY STRING
          truck_qty: allocation.truck_qty !== undefined ? allocation.truck_qty : (job?.truck_qty ?? (cleanedVehicles.filter(v => !/bus/i.test(v)).length || 1))
        };
      }

      const { error, data: updatedRows } = await updateJobInSupabase(jobId, payload);
      if (error) alert(`Error: ${error.message}`);
      else if (!updatedRows || updatedRows.length === 0) {
        alert(`Warning: Job #${jobId} could not be updated in the database (it may have been modified or renamed). Refreshing schedule...`);
      } else {
        await logActivity(
          approved ? 'APPROVE' : 'REJECT',
          'Job Schedule',
          jobId,
          `${approved ? 'Approved' : 'Rejected'} new job schedule #${jobId} (Shipper: "${job.shipper_name}", Date: ${job.job_date})`,
          job.shipper_name,
          job,
          payload,
          currentUser,
          `Supervisory workflow authorization by ${currentUser?.name || 'Supervisor'}`,
          `Status changed from PENDING_ADD to ${newStatus}. ${allocation ? `Allocated TL: ${allocation.team_leader}, ${allocation.vehicles.length} vehicle(s), ${allocation.writer_crew.length} crew.` : ''}`
        );
      }
    }
    if (job.status === JobStatus.PENDING_DELETE) {
      if (approved) {
        const currentBranch = activeBranch || 'UAE';
        try {
          const savedArchive = safeLocalStorage.getItem(`writer_deleted_jobs_archive_${currentBranch}`);
          let archive: any[] = [];
          try { archive = JSON.parse(savedArchive || '[]'); } catch (_) {}
          archive.push({
            ...job,
            deleted_at: Date.now(),
            deleted_by: currentUser?.name || 'Admin',
            source: 'Approved Deletion Queue',
            reason: `Deletion approved by supervisor ${currentUser?.name || 'Admin'}`
          });
          safeLocalStorage.setItem(`writer_deleted_jobs_archive_${currentBranch}`, JSON.stringify(archive.slice(-200)));
        } catch (e) {}

        const { error } = await supabase.from('jobs').delete().eq('id', jobId);
        if (error) alert(`Error: ${error.message}`);
        else {
          await logActivity(
            'APPROVE',
            'Job Schedule',
            jobId,
            `Approved deletion request for job #${jobId} (Shipper: "${job.shipper_name}")`,
            job.shipper_name,
            job,
            null,
            currentUser,
            `Supervisor ${currentUser?.name || 'Admin'} approved pending deletion submitted by ${job.last_edited_by || 'User'}`,
            `Job record deleted from active schedule. Full snapshot backed up for disaster recovery.`
          );
        }
      } else {
        const { error } = await updateJobInSupabase(jobId, { 
          status: JobStatus.ACTIVE,
          last_edited_by: currentUser?.name || 'Unknown',
          last_edited_at: Date.now()
        });
        if (error) alert(`Error: ${error.message}`);
        else {
          await logActivity(
            'REJECT',
            'Job Schedule',
            jobId,
            `Rejected deletion request for job #${jobId} (Shipper: ${job.shipper_name})`,
            job.shipper_name,
            job
          );
        }
      }
    }
    await fetchJobs();
  };

  const handleSetLimit = async (date: string, limit: number) => {
    const newLimits = { ...settings.daily_job_limits, [date]: limit };
    const { error } = await supabase.from('system_settings').update({ daily_job_limits: newLimits }).eq('id', 1);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('EDIT', 'Capacity Settings', date, `Set daily job capacity limit for ${date} to ${limit}`, date);
      await fetchSettings();
    }
  };

  const handleSetWarehouseLimit = async (date: string, limit: number) => {
    // Clamp capacity between 5 and 10 per day
    const clampedLimit = Math.min(10, Math.max(5, limit));
    const currentWhLimits = settings.warehouse_daily_job_limits || {};
    const updatedWhLimits = { ...currentWhLimits, [date]: clampedLimit };
    
    const updatedDailyLimits = {
      ...(settings.daily_job_limits || {}),
      __warehouse_limits: updatedWhLimits
    };

    const { error } = await supabase.from('system_settings').update({ daily_job_limits: updatedDailyLimits }).eq('id', 1);
    if (error) alert(`Error updating warehouse capacity: ${error.message}`);
    else {
      await logActivity('EDIT', 'Capacity Settings', date, `Set warehouse daily job capacity for ${date} to ${clampedLimit} (Min 5, Max 10)`, date);
      await fetchSettings();
    }
  };

  const handleSetWarehouseDefaultCapacity = async (capacity: number) => {
    const clamped = Math.min(10, Math.max(5, capacity));
    const updatedDailyLimits = {
      ...(settings.daily_job_limits || {}),
      __warehouse_default: clamped
    };

    const { error } = await supabase.from('system_settings').update({ daily_job_limits: updatedDailyLimits }).eq('id', 1);
    if (error) alert(`Error updating default warehouse capacity: ${error.message}`);
    else {
      await logActivity('EDIT', 'Capacity Settings', 'warehouse_default', `Set default warehouse daily capacity to ${clamped} (Min 5, Max 10)`);
      await fetchSettings();
    }
  };

  const handleToggleHoliday = async (date: string) => {
    const isHoliday = settings.holidays.includes(date);
    const newHolidays = isHoliday ? settings.holidays.filter(h => h !== date) : [...settings.holidays, date];
    const newLimits = { ...settings.daily_job_limits };
    newLimits[date] = isHoliday ? 10 : 0; // Set to 0 if holiday, otherwise default
    
    const { error } = await supabase.from('system_settings').update({ holidays: newHolidays, daily_job_limits: newLimits }).eq('id', 1);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('EDIT', 'Capacity Settings', date, `${isHoliday ? 'Removed' : 'Added'} holiday override on ${date}`, date);
      await fetchSettings();
    }
  };

  const handleUpdateLogo = async (base64: string) => {
    const { error } = await supabase.from('system_settings').update({ company_logo: base64 }).eq('id', 1);
    if (error) alert(`Error updating logo: ${error.message}`);
    else {
      await logActivity('EDIT', 'System Settings', 'logo', 'Updated company logo brand branding');
      await fetchSettings();
    }
  };

  const handleUpdateSystemAlert = async (alertData: SystemSettings['system_alert']) => {
    const { error } = await supabase.from('system_settings').update({ system_alert: alertData }).eq('id', 1);
    if (error && (error.code === '42703' || error.message?.includes('system_alert') || error.message?.includes('column'))) {
      // Fallback: persist inside daily_job_limits.__system_alert if column does not exist yet
      const updatedDailyLimits = {
        ...(settings.daily_job_limits || {}),
        __system_alert: alertData
      };
      const { error: fbError } = await supabase.from('system_settings').update({ daily_job_limits: updatedDailyLimits }).eq('id', 1);
      if (fbError) {
        alert(`Error updating system alert: ${fbError.message}`);
        return;
      }
    } else if (error) {
      alert(`Error updating system alert: ${error.message}`);
      return;
    }
    await logActivity('EDIT', 'System Settings', 'system_alert', `Updated global banner alert: "${alertData.title}" (${alertData.active ? 'Active' : 'Inactive'})`);
    await fetchSettings();
    alert("System Alert Updated Successfully.");
  };

  const handleUpdatePersonnelStatus = async (id: string, status: Personnel['status']) => {
    const targetPerson = personnel.find(p => p.id === id);
    const { error } = await supabase.from('personnel').update({ status }).eq('id', id);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('STATUS_CHANGE', 'Fleet & Crew', id, `Updated duty status to "${status}" for crew member ${targetPerson?.name || id}`, targetPerson?.name);
      await fetchPersonnel();
    }
  };

  const handleAddPersonnel = async (person: Omit<Personnel, 'id'>): Promise<boolean> => {
    const cleanName = typeof person.name === 'string' ? normalizeResourceName(person.name) : person.name;
    const cleanType = typeof person.type === 'string' ? (normalizeResourceName(person.type) as any) : person.type;
    // Prevent creating duplicate crew entries with the same name in the active branch
    const duplicate = personnel.find(p => normalizeResourceName(p.name).toLowerCase() === (cleanName || '').toLowerCase());
    if (duplicate) {
      alert(`"${duplicate.name}" already exists in Fleet & Crew (${duplicate.type || 'Crew'}). Any crew member can now be assigned as either Team Leader or Crew Member directly in Job Schedule — please edit the existing profile instead of creating a duplicate.`);
      return false;
    }
    const sanitizedPerson = {
      ...person,
      branch: activeBranch || 'UAE',
      name: cleanName,
      type: cleanType,
      employee_id: typeof person.employee_id === 'string' ? person.employee_id.trim() : person.employee_id,
      emirates_id: typeof person.emirates_id === 'string' ? person.emirates_id.trim() : person.emirates_id,
    };
    let { error } = await supabase.from('personnel').insert([sanitizedPerson]);
    if (error && (error.message.includes('branch') || error.code === '42703')) {
      const { branch, ...stripped } = sanitizedPerson;
      const { error: retryError } = await supabase.from('personnel').insert([stripped]);
      error = retryError;
    }
    if (error) {
      if (error.message.includes("Could not find the 'type' column") || error.message.includes("column \"type\" of relation \"personnel\" does not exist")) {
        alert("Database Error: The 'personnel' table is missing the 'type' column. Please run the migration script in Supabase.");
      } else {
        alert(`Error: ${error.message}`);
      }
      return false;
    } else {
      await logActivity('CREATE', 'Fleet & Crew', sanitizedPerson.employee_id || sanitizedPerson.name, `Added crew member ${sanitizedPerson.name} (${sanitizedPerson.type})`, sanitizedPerson.name, null, sanitizedPerson);
      await fetchPersonnel();
      return true;
    }
  };

  const handleEditPersonnel = async (person: Personnel): Promise<boolean> => {
    const previousPerson = personnel.find(p => p.id === person.id) || null;
    const sanitizedPerson = {
      ...person,
      branch: person.branch || activeBranch || 'UAE',
      name: typeof person.name === 'string' ? normalizeResourceName(person.name) : person.name,
      type: typeof person.type === 'string' ? (normalizeResourceName(person.type) as any) : person.type,
      employee_id: typeof person.employee_id === 'string' ? person.employee_id.trim() : person.employee_id,
      emirates_id: typeof person.emirates_id === 'string' ? person.emirates_id.trim() : person.emirates_id,
    };
    const { error } = await supabase.from('personnel').update({
        branch: sanitizedPerson.branch,
        name: sanitizedPerson.name,
        type: sanitizedPerson.type,
        employee_id: sanitizedPerson.employee_id,
        emirates_id: sanitizedPerson.emirates_id,
        license_number: sanitizedPerson.license_number,
        status: sanitizedPerson.status,
        is_outsource: sanitizedPerson.is_outsource || false,
        vendor_name: sanitizedPerson.vendor_name || null
    }).eq('id', sanitizedPerson.id);

    if (error) {
      alert(`Error updating personnel: ${error.message}`);
      return false;
    } else {
      await logActivity('EDIT', 'Fleet & Crew', sanitizedPerson.id, `Updated crew member details for ${sanitizedPerson.name}`, sanitizedPerson.name, previousPerson, sanitizedPerson);
      await fetchPersonnel();
      return true;
    }
  };
  
  const handleUpdateVehicleStatus = async (id: string, status: Vehicle['status']) => {
     const targetVehicle = vehicles.find(v => v.id === id);
     const { error } = await supabase.from('vehicles').update({ status }).eq('id', id);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('STATUS_CHANGE', 'Fleet & Crew', id, `Updated vehicle status to "${status}" for ${targetVehicle?.name || id}`, targetVehicle?.name);
      await fetchVehicles();
    }
  };

  const handleAddVehicle = async (vehicle: Omit<Vehicle, 'id'>) => {
    const sanitizedVehicle = {
      ...vehicle,
      branch: activeBranch || 'UAE',
      name: typeof vehicle.name === 'string' ? normalizeResourceName(vehicle.name) : vehicle.name,
      plate: typeof vehicle.plate === 'string' ? vehicle.plate.trim() : vehicle.plate
    };
    let { error } = await supabase.from('vehicles').insert([sanitizedVehicle]);
    if (error && (error.message.includes('branch') || error.code === '42703')) {
      const { branch, ...withoutBranch } = sanitizedVehicle;
      const { error: retryError } = await supabase.from('vehicles').insert([withoutBranch]);
      error = retryError;
    }
    if (error) {
      if (error.message.includes("column \"name\" of relation \"vehicles\" does not exist")) {
        alert("Database Error: The 'vehicles' table is missing columns. Please run the migration script.");
      } else {
        alert(`Error: ${error.message}`);
      }
    } else {
      await logActivity('CREATE', 'Fleet & Crew', sanitizedVehicle.plate || sanitizedVehicle.name, `Added fleet vehicle ${sanitizedVehicle.name} (${sanitizedVehicle.plate})`, sanitizedVehicle.name, null, sanitizedVehicle);
      await fetchVehicles();
    }
  };

  const handleEditVehicle = async (vehicle: Vehicle) => {
     const sanitizedName = typeof vehicle.name === 'string' ? normalizeResourceName(vehicle.name) : vehicle.name;
     const sanitizedPlate = typeof vehicle.plate === 'string' ? vehicle.plate.trim() : vehicle.plate;
     const { error } = await supabase.from('vehicles').update({
        name: sanitizedName,
        plate: sanitizedPlate,
        status: vehicle.status,
        is_outsource: vehicle.is_outsource || false,
        vendor_name: vehicle.vendor_name || null
     }).eq('id', vehicle.id);
     
     if (error) alert(`Error updating vehicle: ${error.message}`);
     else {
       await logActivity('EDIT', 'Fleet & Crew', vehicle.id, `Updated vehicle details for ${sanitizedName} (${sanitizedPlate})`, sanitizedName, null, vehicle);
       await fetchVehicles();
     }
  };

  const handleDeletePersonnel = async (id: string) => {
    const targetPerson = personnel.find(p => p.id === id);
    const { error } = await supabase.from('personnel').delete().eq('id', id);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('DELETE', 'Fleet & Crew', id, `Removed crew member ${targetPerson?.name || id}`, targetPerson?.name, targetPerson);
      await fetchPersonnel();
    }
  };

  const handleDeleteVehicle = async (id: string) => {
    const targetVehicle = vehicles.find(v => v.id === id);
    const { error } = await supabase.from('vehicles').delete().eq('id', id);
    if (error) alert(`Error: ${error.message}`);
    else {
      await logActivity('DELETE', 'Fleet & Crew', id, `Removed vehicle ${targetVehicle?.name || id}`, targetVehicle?.name, targetVehicle);
      await fetchVehicles();
    }
  };

  const handleDeleteUser = async (id: string) => {
    if (currentUser && currentUser.id === id) {
       addNotification('You cannot delete your own active administrator account.', 'warning');
       return;
    }
    const targetUser = allCredentials.find(u => u.profile.id === id);
    const newList = allCredentials.filter(u => u.profile.id !== id);
    await updateAndSaveCredentials(newList);
    await logActivity('DELETE', 'User Access', id, `Deleted user account for ${targetUser?.profile?.name || id}`, targetUser?.profile?.name, targetUser?.profile);
    addNotification('User account deleted successfully.', 'success');
  };

  const handleUpdateUserStatus = async (id: string, status: 'Active' | 'Disabled') => {
    const targetUser = allCredentials.find(u => u.profile.id === id);
    // Update local state for credentials and sync immediately
    const newList = allCredentials.map(u => u.profile.id === id ? { ...u, profile: { ...u.profile, status } } : u);
    await updateAndSaveCredentials(newList);
    await logActivity('STATUS_CHANGE', 'User Access', id, `Set account status to ${status} for user ${targetUser?.profile?.name || id}`, targetUser?.profile?.name);
  };

  const handleUpdateUser = async (updatedUser: UserProfile) => {
    const newList = allCredentials.map(u => {
        if (u.profile.id === updatedUser.id) {
            return { 
              ...u, 
              username: updatedUser.username || u.username,
              password: updatedUser.password || u.password,
              profile: {
                ...updatedUser,
                username: updatedUser.username || u.profile.username,
                password: updatedUser.password || u.profile.password
              }
            };
        }
        return u;
    });
    await updateAndSaveCredentials(newList);
    await logActivity('EDIT', 'User Access', updatedUser.id, `Updated user profile/permissions for ${updatedUser.name}`, updatedUser.name, null, updatedUser);

    // If we're updating the currently logged in user, refresh their session data too
    if (currentUser && currentUser.id === updatedUser.id) {
        setCurrentUser({
          ...updatedUser,
          username: updatedUser.username || currentUser.username,
          password: updatedUser.password || currentUser.password
        });
    }
  };

  const handleAddSystemUser = async (newUser: any) => {
     // Create a new mock user credential
     const newMockUser: MockUser = {
        username: newUser.username,
        password: newUser.password,
        profile: {
            id: `user-${Date.now()}`,
            employee_id: newUser.employee_id,
            name: newUser.name,
            role: newUser.role,
            username: newUser.username,
            password: newUser.password,
            permissions: newUser.permissions, // Added permissions
            avatar: newUser.avatar,
            status: newUser.status,
            branch: newUser.branch || 'UAE',
            allowed_branches: newUser.allowed_branches && newUser.allowed_branches.length > 0
              ? newUser.allowed_branches
              : ['UAE']
        }
     };
     
     const newList = [...allCredentials, newMockUser];
     await updateAndSaveCredentials(newList);
     await logActivity('CREATE', 'User Access', newMockUser.profile.id, `Created new system user account for ${newUser.name} (${newUser.role})`, newUser.name, null, newMockUser.profile);
     alert(`Account created for ${newUser.name}. Login: ${newUser.username} / ${newUser.password}`);
  };
  
  const handleSaveProfileCredentials = async (newUsername: string, newPassword: string) => {
    if (!currentUser) return;
    
    // Update local state credentials array
    const newList = allCredentials.map(u => {
      if (u.profile.id === currentUser.id) {
         return {
           ...u,
           username: newUsername,
           password: newPassword,
           profile: {
             ...u.profile,
             username: newUsername,
             password: newPassword
           }
         };
      }
      return u;
    });
    
    await updateAndSaveCredentials(newList);

    // Also update current active session with the updated profile
    setCurrentUser(prev => prev ? {
      ...prev,
      username: newUsername,
      password: newPassword
    } : null);
    
    addNotification('Your profile account credentials have been changed successfully.', 'success');
  };

  const handleSelectBranch = useCallback((branch: BranchCode) => {
    if (currentUser) {
      const allowed = (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01')
        ? (currentUser.allowed_branches && currentUser.allowed_branches.length > 0 ? currentUser.allowed_branches : ['UAE', 'KSA', 'QATAR'])
        : (currentUser.allowed_branches && currentUser.allowed_branches.length > 0
            ? currentUser.allowed_branches
            : [(currentUser.branch || 'UAE') as BranchCode]);
      
      if (!allowed.includes(branch)) {
        addNotification(`Access Denied: You are UNAUTHORIZED to use the ${BRANCHES[branch]?.name || branch} branch. Authorized hubs: ${allowed.join(', ')}.`, 'error');
        return;
      }
    }

    // Clear stale data from previous branch
    setJobs([]);
    setSurveys([]);
    setChecklists([]);
    setPatrolLogs([]);
    setSafetyChecks([]);
    setSurpriseVisits([]);
    setDailyMonitoring([]);
    setActivityLogs([]);

    setActiveBranch(branch);
    safeSessionStorage.setItem('writer_active_branch', branch);
    setIsBranchModalOpen(false);
    addNotification(`Active Branch: ${BRANCHES[branch].name} (${branch})`, 'info');
  }, [currentUser, addNotification]);

  const handleLogin = (user: UserProfile, latestUsers?: MockUser[]) => {
    if (latestUsers) {
      setAllCredentials(latestUsers);
      fetchedCredentialsRef.current = JSON.stringify(latestUsers);
      safeLocalStorage.setItem('writer_system_users', JSON.stringify(latestUsers));
    }
    setCurrentUser(user);

    // Prompt user to select branch, or auto-assign if only 1 authorized
    const allowed: BranchCode[] = (user.role === UserRole.ADMIN || user.role === UserRole.SEMI_ADMIN || user.employee_id === 'OPS-ADMIN-01')
      ? (user.allowed_branches && user.allowed_branches.length > 0 ? user.allowed_branches : (['UAE', 'KSA', 'QATAR'] as BranchCode[]))
      : (user.allowed_branches && user.allowed_branches.length > 0 
          ? user.allowed_branches 
          : [(user.branch || 'UAE') as BranchCode]);

    if (allowed.length === 1) {
      setActiveBranch(allowed[0]);
      safeSessionStorage.setItem('writer_active_branch', allowed[0]);
      setIsBranchModalOpen(false);
    } else {
      // Set initial branch to user's assigned branch if authorized (e.g. QATAR for Reena, UAE for Karthik/Admin)
      const defaultBranch = (user.branch && allowed.includes(user.branch as BranchCode)) ? (user.branch as BranchCode) : allowed[0];
      setActiveBranch(defaultBranch);
      safeSessionStorage.setItem('writer_active_branch', defaultBranch);
      setIsBranchModalOpen(false);
    }

    // Synchronize & record login event into centralized audit log
    logActivity(
      'STATUS_CHANGE', 
      'User Access', 
      user.id || user.employee_id || 'LOGIN', 
      `User "${user.name}" (${user.role} - ID: ${user.employee_id || user.id}) logged into the system.`,
      user.name,
      null,
      null,
      user
    );

    // Reset active tab to a safe default if current default isn't allowed
    if (user.role !== UserRole.ADMIN && (!user.permissions || !user.permissions.dashboard)) {
        // Find first allowed tab
        const allowedTab = user.permissions ? Object.entries(user.permissions).find(([_, val]) => val) : null;
        if (allowedTab) {
            // Map permission keys back to tab IDs if they differ
            const map: Record<string, string> = {
                dashboard: 'dashboard',
                schedule: 'schedule',
                jobBoard: 'dashboard', // Mapped to dashboard as job-board doesn't exist
                warehouse: 'warehouse',
                importClearance: 'import-clearance',
                approvals: 'approvals',
                surveyTracker: 'survey-tracker',
                digitalPackingList: 'writer-docs', // Mapped to writer-docs
                warehouseChecklist: 'warehouse-checklist',
                writerDocs: 'writer-docs',
                inventory: 'inventory',
                tracking: 'tracking',
                transporter: 'transporter',
                resources: 'resources',
                capacity: 'capacity',
                users: 'users',
                ai: 'ai'
            };
            const targetTab = map[allowedTab[0]] || 'dashboard';
            setActiveTab(targetTab as any);
        } else {
            setActiveTab('dashboard');
        }
    } else {
        setActiveTab('dashboard');
    }
  };

  const handleLogout = () => {
    if (currentUser) {
      logActivity(
        'STATUS_CHANGE',
        'User Access',
        currentUser.id || currentUser.employee_id || 'LOGOUT',
        `User "${currentUser.name}" logged out of the system.`,
        currentUser.name
      );
    }
    safeSessionStorage.removeItem('writer_active_branch');
    safeSessionStorage.removeItem('writer_current_user');
    setActiveBranch(null);
    setCurrentUser(null);
    setJobs([]);
    setSurveys([]);
    setChecklists([]);
    setPatrolLogs([]);
    setSafetyChecks([]);
    setSurpriseVisits([]);
    setDailyMonitoring([]);
    setActivityLogs([]);
    setIsBranchModalOpen(false);
  };

  const handleSundayConfirm = (action: 'Skip' | 'Include') => {
    if (!sundayPrompt) return;
    const { job, mode, oldId } = sundayPrompt;
    const updatedJob = { ...job, sunday_handling: action };
    setSundayPrompt(null);
    if (mode === 'add') {
      handleAddJob(updatedJob);
    } else {
      handleEditJob(updatedJob as Job, oldId);
    }
  };

  const closeMobileMenu = () => setIsMobileMenuOpen(false);

  // Public Tracking Route
  if (trackJobId) {
    return <PublicTracking jobId={trackJobId} />;
  }

  if (!currentUser) {
    return (
      <LoginScreen onLogin={handleLogin} users={allCredentials} logo={settings.company_logo} />
    );
  }

  const currentUserAllowedBranches: BranchCode[] = (currentUser.role === UserRole.ADMIN || currentUser.role === UserRole.SEMI_ADMIN || currentUser.employee_id === 'OPS-ADMIN-01')
    ? (currentUser.allowed_branches && currentUser.allowed_branches.length > 0 ? currentUser.allowed_branches : ['UAE', 'KSA', 'QATAR'])
    : (currentUser.allowed_branches && currentUser.allowed_branches.length > 0 
        ? currentUser.allowed_branches 
        : [(currentUser.branch || 'UAE') as BranchCode]);

  // Enforce mandatory branch selection right after login or if active branch is unauthorized
  if (!activeBranch || !currentUserAllowedBranches.includes(activeBranch)) {
    return (
      <BranchSelectionModal
        isOpen={true}
        isMandatory={true}
        currentUser={currentUser}
        activeBranch={activeBranch && currentUserAllowedBranches.includes(activeBranch) ? activeBranch : undefined}
        onSelectBranch={handleSelectBranch}
      />
    );
  }

  // Users restricted to view only Final Assessment in Job Costing
  const restrictedCostingUsers = [
    'OPS-101', 'OPS-102', 'OPS-103', 'OPS-104', 'OPS-105', 
    'OPS-201', 'OPS-202', 'OPS-203'
  ];

  return (
    <div className="flex min-h-screen bg-[#f8fafc] text-slate-900 font-sans selection:bg-blue-100 selection:text-blue-900 overflow-hidden w-full">
      <HolidayAlertModal isOpen={showHolidayAlert} onClose={() => setShowHolidayAlert(false)} />
      
      {/* Branch Selection & Switcher Modal */}
      <BranchSelectionModal
        isOpen={isBranchModalOpen}
        isMandatory={false}
        currentUser={currentUser}
        activeBranch={activeBranch}
        onSelectBranch={handleSelectBranch}
        onClose={() => setIsBranchModalOpen(false)}
      />

      {currentUser && (
        <ProfileUpdateModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
          currentUser={currentUser}
          allUsers={allCredentials}
          onSave={handleSaveProfileCredentials}
        />
      )}
      
      {sundayPrompt && (
        <SundayJobModal 
          isOpen={!!sundayPrompt}
          onClose={() => setSundayPrompt(null)}
          onConfirm={handleSundayConfirm}
          jobDetails={{
            startDate: sundayPrompt.job.job_date || getUAEToday(),
            duration: sundayPrompt.job.duration || 1,
            title: (sundayPrompt.job as any).title || sundayPrompt.job.id || 'Job Request'
          }}
        />
      )}
      
      {/* Global System Alert Modal */}
      {settings.system_alert && (
        <SystemAlertModal 
          isOpen={showSystemAlert && settings.system_alert.active}
          title={settings.system_alert.title}
          message={settings.system_alert.message}
          type={settings.system_alert.type}
          onClose={() => setShowSystemAlert(false)}
        />
      )}

      {/* Admin Delete Confirmation Modal */}
      {deleteConfirmation && (
        <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm z-[9999] flex items-center justify-center p-3 sm:p-4 overflow-y-auto" id="admin_delete_confirm_overlay">
          <div className="bg-white rounded-xl shadow-2xl border border-slate-100 max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200 my-auto" id="admin_delete_confirm_modal">
            {/* Header */}
            <div className="bg-rose-50 px-6 py-5 border-b border-rose-100 flex items-start gap-4">
              <div className="p-2 bg-rose-100 text-rose-600 rounded-lg">
                <AlertTriangle className="w-6 h-6 animate-bounce" />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-sm font-black text-rose-950 uppercase tracking-wider">Confirm Job Deletion</h3>
                <p className="text-xs text-rose-700/80 mt-1 font-semibold">This is a highly destructive, irreversible operation!</p>
              </div>
              <button 
                onClick={() => setDeleteConfirmation(null)}
                className="text-rose-400 hover:text-rose-700 p-1 rounded-lg hover:bg-rose-100/50 transition-colors"
                type="button"
                id="admin_delete_close_btn"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <form onSubmit={(e) => { e.preventDefault(); handleConfirmAdminDelete(); }} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                You are about to permanently delete <strong className="text-slate-900 font-bold">"{deleteConfirmation.title}"</strong> from the active job schedule.
              </p>
              
              <div className="bg-slate-50 p-3.5 rounded-lg border border-slate-200/60 text-[11px] text-slate-500 space-y-1 font-mono">
                <p>• Removes all driver and writer vehicle allocations</p>
                <p>• Clears scheduled dates and logs permanently</p>
              </div>

              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                  Type <span className="text-rose-600 font-black">"Confirm"</span> to proceed:
                </label>
                <input
                  type="text"
                  required
                  value={deleteInputText}
                  onChange={(e) => setDeleteInputText(e.target.value)}
                  placeholder="Confirm"
                  className="w-full px-3 py-2 text-sm border-2 border-slate-200 rounded-lg focus:border-rose-500 focus:ring-0 outline-none transition-all font-mono placeholder:text-slate-300"
                  autoFocus
                  id="admin_delete_input"
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmation(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 text-slate-700 tracking-wide rounded-lg transition-colors border border-slate-200"
                  id="admin_delete_cancel_btn"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={deleteInputText.trim().toLowerCase() !== "confirm"}
                  className={`px-5 py-2 text-xs font-semibold text-white tracking-wide rounded-lg transition-all shadow-sm ${
                    deleteInputText.trim().toLowerCase() === "confirm"
                      ? "bg-rose-600 hover:bg-rose-700 hover:shadow-md cursor-pointer"
                      : "bg-rose-300 cursor-not-allowed opacity-60"
                  }`}
                  id="admin_delete_btn"
                >
                  Permanently Delete
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      
      {/* Mobile Sidebar Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="fixed inset-0 bg-slate-900/60 z-40 lg:hidden backdrop-blur-md transition-all duration-300"
          onClick={closeMobileMenu}
        />
      )}

      {/* Sidebar Component with mobile props */}
      <Sidebar 
        activeTab={activeTab} 
        setActiveTab={(tab) => { setActiveTab(tab); closeMobileMenu(); }} 
        currentUser={currentUser} 
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={closeMobileMenu}
        activeBranch={activeBranch || 'UAE'}
        onOpenBranchModal={() => setIsBranchModalOpen(true)}
      />

      <div className="flex-1 flex flex-col h-screen overflow-hidden w-full min-w-0 relative">
        <header className="h-16 md:h-20 border-b bg-white/90 backdrop-blur-xl flex items-center justify-between px-2 sm:px-6 md:px-8 lg:px-10 sticky top-0 z-30 shadow-sm shrink-0 w-full min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-4 md:gap-6 min-w-0">
            {/* Mobile Menu Button */}
            <button 
              onClick={() => setIsMobileMenuOpen(true)}
              className="p-2 -ml-1 hover:bg-slate-50 rounded-xl transition-colors lg:hidden"
            >
              <Menu className="w-6 h-6 text-slate-600" />
            </button>

            {/* Desktop Collapse Button */}
            <button 
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="hidden lg:block p-2.5 hover:bg-slate-50 rounded-xl transition-colors border border-transparent hover:border-slate-200"
              title={isSidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            >
              <Menu className="w-5 h-5 text-slate-600" />
            </button>

            <div className="flex items-center gap-2 md:gap-8">
              <h1 className="font-bold text-base md:text-xl text-slate-800 tracking-tight uppercase border-r pr-2 sm:pr-3 md:pr-8 border-slate-200 hidden sm:block shrink-0">Ops Central</h1>
              <div className="flex items-center gap-1.5 md:gap-3 bg-slate-50 px-2.5 py-1 md:px-4 md:py-2 rounded-full border border-slate-100">
                <span className="w-1.5 h-1.5 md:w-2.5 md:h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                <span className="text-[8px] md:text-[10px] text-slate-500 font-black uppercase tracking-widest leading-none">
                  {currentUser.role}
                </span>
              </div>

              {/* Active Branch Badge & Switcher Button in Header */}
              {activeBranch && (
                <button
                  type="button"
                  onClick={() => setIsBranchModalOpen(true)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/80 hover:bg-blue-50/70 hover:border-blue-300 transition-all shadow-sm group"
                  title={`Active Branch: ${BRANCHES[activeBranch]?.name} (${activeBranch}). Click to switch branch.`}
                >
                  <span className="text-base leading-none">{BRANCHES[activeBranch]?.flag}</span>
                  <div className="flex flex-col text-left">
                    <span className="text-[11px] font-black text-slate-800 leading-tight flex items-center gap-1 group-hover:text-blue-700">
                      <span>{activeBranch}</span>
                      <span className="text-[10px] text-slate-400 font-normal hidden sm:inline">Hub</span>
                    </span>
                    <span className="text-[9px] text-slate-500 font-semibold leading-tight hidden md:inline">
                      {BRANCHES[activeBranch]?.currency}
                    </span>
                  </div>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 transition-colors ml-0.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-8">
            {/* Global Search - Strict Branch Isolation */}
            <div className="relative hidden lg:block">
              <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 w-72 group focus-within:ring-2 focus-within:ring-blue-500/20 transition-all">
                <Search className="w-4 h-4 text-slate-400" />
                <input 
                  type="text" 
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                  onFocus={() => setIsGlobalSearchFocused(true)}
                  onBlur={() => setTimeout(() => setIsGlobalSearchFocused(false), 200)}
                  placeholder={`Search ${activeBranch || 'UAE'} jobs & records...`} 
                  className="bg-transparent border-none outline-none text-xs ml-3 w-full font-medium placeholder:text-slate-400" 
                />
                {globalSearchQuery && (
                  <button 
                    onClick={() => { setGlobalSearchQuery(''); setIsGlobalSearchFocused(false); }}
                    className="text-slate-400 hover:text-slate-600 ml-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Instant Search Results Dropdown */}
              {isGlobalSearchFocused && globalSearchQuery.trim() && (
                <div 
                  className="absolute left-0 right-0 top-full mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50 animate-in fade-in zoom-in-95 duration-150"
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <div className="p-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <span>{BRANCHES[activeBranch || 'UAE']?.flag}</span>
                      <span>{BRANCHES[activeBranch || 'UAE']?.name} Search</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-bold">{matchingSearchJobs.length} match(es)</span>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {matchingSearchJobs.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        No {activeBranch} jobs matching "{globalSearchQuery}"
                      </div>
                    ) : (
                      matchingSearchJobs.map((j) => (
                        <div
                          key={j.id}
                          onClick={() => {
                            setActiveTab('schedule');
                            setIsGlobalSearchFocused(false);
                            setGlobalSearchQuery('');
                          }}
                          className="p-3 hover:bg-blue-50/60 cursor-pointer transition-colors flex items-center justify-between gap-3 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-slate-900 truncate">
                                {j.shipper_name || 'Unnamed Client'}
                              </span>
                              <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded">
                                {j.id}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 truncate flex items-center gap-2 mt-0.5">
                              <span>{j.location || 'Location not set'}</span>
                              <span>&bull;</span>
                              <span>{j.job_date}</span>
                            </div>
                          </div>
                          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                            j.status === JobStatus.ACTIVE ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {j.status || 'Active'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button 
              onClick={() => {
                setActiveTab('schedule');
              }}
              className="lg:hidden p-2 text-slate-500 hover:bg-slate-50 rounded-lg"
              title="Search jobs"
            >
              <Search className="w-5 h-5" />
            </button>

            {/* Navigation Lock (Guard Mode) */}
            <button 
              onClick={() => setIsNavigationLocked(!isNavigationLocked)}
              className={`p-2 md:p-2.5 rounded-xl transition-all shadow-sm flex items-center gap-2 border ${
                isNavigationLocked 
                ? 'bg-rose-600 border-rose-500 text-white shadow-rose-200' 
                : 'bg-white border-slate-100 text-slate-400 hover:border-emerald-200 hover:text-emerald-600'
              }`}
              title={isNavigationLocked ? 'Unlock Navigation' : 'Lock Navigation (Guard Mode)'}
            >
              {isNavigationLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
              <span className="hidden md:inline lg:inline text-[10px] font-black uppercase tracking-widest leading-none">
                {isNavigationLocked ? 'Locked' : 'Guard'}
              </span>
            </button>

            {/* Notification Bell */}
            <div className="relative" ref={notifRef}>
                <button 
                  onClick={handleToggleNotif}
                  className="relative p-2 md:p-2.5 hover:bg-slate-50 rounded-xl transition-colors border border-transparent hover:border-slate-200 outline-none"
                >
                  <Bell className="w-5 h-5 text-slate-500" />
                  {unreadCount > 0 && (
                    <span className="absolute top-2 right-2 w-2 md:w-2.5 h-2 md:h-2.5 bg-rose-500 rounded-full border-2 border-white shadow-sm animate-pulse"></span>
                  )}
                </button>

                {isNotifOpen && (
                  <div className="absolute right-0 top-full mt-2 w-80 bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden z-50 animate-in slide-in-from-top-2 duration-200">
                    <div className="p-4 border-b border-slate-50 flex justify-between items-center bg-slate-50/50">
                      <h4 className="font-bold text-xs uppercase tracking-widest text-slate-500">Notifications</h4>
                      <span className="text-[10px] font-bold bg-blue-100 text-blue-600 px-2 py-0.5 rounded-full">{notifications.length}</span>
                    </div>
                    <div className="max-h-[300px] overflow-y-auto custom-scrollbar">
                      {notifications.length === 0 ? (
                        <div className="p-8 text-center text-slate-400 text-xs font-medium">No new notifications</div>
                      ) : (
                        notifications.map((notif) => (
                          <div key={notif.id} className={`p-4 border-b border-slate-50 last:border-0 hover:bg-slate-50 transition-colors flex gap-3 items-start ${!notif.read ? 'bg-blue-50/30' : ''}`}>
                             <div className={`mt-0.5 rounded-full shrink-0 p-1 ${notif.type === 'success' ? 'text-emerald-500 bg-emerald-100' : 'text-rose-500 bg-rose-100'}`}>
                                {notif.type === 'success' ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                             </div>
                             <div>
                                <p className="text-xs font-bold text-slate-800 leading-snug">{notif.text}</p>
                                <p className="text-[10px] text-slate-400 mt-1">{notif.time}</p>
                             </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
            </div>

            <div className="flex items-center gap-2 md:gap-5 pl-2 md:pl-8 border-l border-slate-200">
              <button
                onClick={() => setIsProfileModalOpen(true)}
                title="Update Profile Credentials"
                className="flex items-center text-left gap-2 md:gap-3 hover:opacity-85 transition-opacity focus:outline-none group"
              >
                <div className="text-right hidden lg:block">
                  <p className="text-[12px] font-bold text-slate-900 leading-none mb-1 group-hover:text-blue-600 transition-colors">{currentUser.name}</p>
                  <p className="text-[9px] text-slate-400 font-medium leading-none uppercase tracking-tighter">{currentUser.employee_id}</p>
                </div>
                <img src={currentUser.avatar} className="w-8 h-8 md:w-10 md:h-10 rounded-xl border border-slate-100 shadow-sm group-hover:border-slate-300 transition-all object-cover" alt="User" referrerPolicy="no-referrer" />
              </button>
              <button
                onClick={handleLogout}
                title="Log Out"
                className="p-1.5 md:p-2 hover:bg-rose-50 rounded-xl transition-colors border border-transparent hover:border-rose-100 group"
              >
                <LogOut className="w-4 h-4 md:w-5 md:h-5 text-slate-400 group-hover:text-rose-500 transition-colors" />
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 p-2 sm:p-4 md:p-8 lg:p-10 overflow-y-auto custom-scrollbar w-full min-w-0">
          <div className="max-w-[1700px] w-full mx-auto pb-12 min-w-0">
            {activeTab === 'dashboard' && (
              <Dashboard 
                jobs={jobs} 
                settings={settings} 
                onSetLimit={handleSetLimit} 
                isAdmin={currentUser.role === UserRole.ADMIN} 
                activeBranch={activeBranch || 'UAE'} 
                users={systemUsers}
                surveys={surveys}
                currentUser={currentUser}
              />
            )}
            {activeTab === 'schedule' && (
              <ScheduleView 
                jobs={jobs} 
                onAddJob={handleAddJob} 
                onEditJob={handleEditJob}
                onDeleteJob={handleDeleteJob}
                onUpdateAllocation={handleUpdateJobAllocation}
                onToggleLock={handleToggleLock}
                onUpdateJobConfirmation={handleUpdateJobConfirmation}
                currentUser={currentUser}
                personnel={personnel}
                vehicles={vehicles}
                users={systemUsers}
                activeBranch={activeBranch || 'UAE'}
                onSelectBranch={handleSelectBranch}
                onOpenBranchModal={() => setIsBranchModalOpen(true)}
                onRefreshResources={() => { fetchPersonnel(); fetchVehicles(); }}
              />
            )}
            {activeTab === 'warehouse' && (
              <WarehouseActivity 
                jobs={jobs} 
                onAddJob={handleAddJob} 
                onEditJob={handleEditJob} 
                onDeleteJob={handleDeleteJob}
                currentUser={currentUser}
                personnel={personnel}
                vehicles={vehicles}
                users={systemUsers}
                settings={settings}
                onSetWarehouseLimit={handleSetWarehouseLimit}
                onOpenCosting={(jobId) => {
                  setCostingJobId(jobId);
                  setActiveTab('inventory');
                }}
                activeBranch={activeBranch || 'UAE'}
              />
            )}
            {activeTab === 'import-clearance' && (
              <ImportClearance 
                jobs={jobs} 
                onAddJob={handleAddJob} 
                onDeleteJob={handleDeleteJob}
                currentUser={currentUser}
                onUpdateCustomsStatus={handleUpdateCustomsStatus}
                logo={settings.company_logo}
                activeBranch={activeBranch || 'UAE'}
              />
            )}
            {activeTab === 'quotations' && (
              <Quotations
                jobs={jobs}
                currentUser={currentUser}
                logo={settings.company_logo}
                activeBranch={activeBranch || 'UAE'}
              />
            )}
            {activeTab === 'approvals' && (
              <ApprovalQueue 
                jobs={jobs} 
                onApproval={handleApproval}
                isAdmin={currentUser.role === UserRole.ADMIN || (currentUser.permissions && currentUser.permissions.approvals) || currentUser.employee_id === 'OPS-ADMIN-01' || currentUser.employee_id === 'OPS-ADMIN-02' || currentUser.name.toLowerCase().includes('karthik') || currentUser.name.toLowerCase().includes('reena')}
                personnel={personnel}
                vehicles={vehicles}
                users={systemUsers}
                settings={settings}
                checklists={checklists}
                patrolLogs={patrolLogs}
                safetyChecks={safetyChecks}
                surpriseVisits={surpriseVisits}
                dailyMonitoring={dailyMonitoring}
                onUpdateChecklist={handleUpdateChecklist}
                onUpdatePatrol={handleUpdatePatrol}
                onUpdateSafety={handleUpdateSafety}
                onUpdateSurprise={handleUpdateSurprise}
                onUpdateDaily={handleUpdateDailyMonitoring}
                currentUser={currentUser}
              />
            )}
            {activeTab === 'survey-tracker' && currentUser && (
              <SurveyTracker 
                surveys={surveys}
                onAddSurvey={handleAddSurvey}
                onUpdateSurvey={handleUpdateSurvey}
                onDeleteSurvey={handleDeleteSurvey}
                currentUser={currentUser}
                onGoSurvey={(survey) => {
                  setPreloadPackingSurvey(survey);
                  setActiveTab('survey-packing');
                }}
              />
            )}
            {activeTab === 'survey-packing' && currentUser && (
              <SurveyPackingList 
                currentUser={currentUser} 
                preloadSurveyData={preloadPackingSurvey}
                onClearPreloadSurveyData={() => setPreloadPackingSurvey(null)}
                logo={settings.company_logo}
                onLogActivity={logActivity}
                activeBranch={activeBranch || 'UAE'}
              />
            )}
            {activeTab === 'warehouse-checklist' && (
              <WarehouseChecklistComponent 
                checklists={checklists}
                patrolLogs={patrolLogs}
                safetyChecks={safetyChecks}
                surpriseVisits={surpriseVisits}
                dailyMonitoring={dailyMonitoring}
                onSave={handleSaveChecklist}
                onUpdate={handleUpdateChecklist}
                onSavePatrol={handleSavePatrol}
                onUpdatePatrol={handleUpdatePatrol}
                onSaveSafety={handleSaveSafety}
                onUpdateSafety={handleUpdateSafety}
                onSaveSurprise={handleSaveSurprise}
                onUpdateSurprise={handleUpdateSurprise}
                onSaveDaily={handleSaveDailyMonitoring}
                onUpdateDaily={handleUpdateDailyMonitoring}
                currentUser={currentUser}
                activeBranch={activeBranch || 'UAE'}
              />
            )}
            {activeTab === 'writer-docs' && (
              <WriterDocs 
                logo={settings.company_logo} 
                onUpdateLogo={handleUpdateLogo}
                isAdmin={currentUser.role === UserRole.ADMIN}
                currentUser={currentUser}
                activeBranch={activeBranch || 'UAE'}
                onSelectBranch={handleSelectBranch}
              />
            )}
            {activeTab === 'inventory' && (
              <Inventory 
                jobs={jobs} 
                users={systemUsers}
                logo={settings.company_logo} 
                isReadOnly={currentUser.role !== UserRole.ADMIN && currentUser.employee_id !== 'OPS-ADMIN-01' && currentUser.employee_id !== 'OPS-ADMIN-02' && !currentUser.name.toLowerCase().includes('karthik') && !currentUser.name.toLowerCase().includes('reena')} // Full Admins or OPS-ADMIN (Karthik/Reena) can edit inventory
                onlyFinalAssessment={restrictedCostingUsers.includes(currentUser.employee_id)} // Restrict costing view for specific users
                initialSelectedJobId={costingJobId}
                onLogActivity={logActivity}
                activeBranch={activeBranch || 'UAE'}
                currentUser={currentUser}
                isAdmin={currentUser.role === UserRole.ADMIN}
              />
            )}
            {activeTab === 'tracking' && <TrackingView jobs={jobs} onUpdateJob={handleUpdateJob} logo={settings.company_logo} />}
            {activeTab === 'transporter' && (
              <Transporter 
                jobs={jobs}
                personnel={personnel}
                vehicles={vehicles}
                currentUser={currentUser}
                onAddJob={handleAddJob}
                onEditJob={handleEditJob}
                onDeleteJob={handleDeleteJob}
                onLogActivity={logActivity}
              />
            )}
            {activeTab === 'groupage-tracker' && (
              <GroupageTracker currentUser={currentUser} activeBranch={activeBranch || 'UAE'} onLogActivity={logActivity} />
            )}
            {activeTab === 'activity-log' && (
              <ActivityLogView 
                logs={activityLogs} 
                jobs={jobs}
                allUsers={systemUsers} 
                currentUser={currentUser} 
                activeBranch={activeBranch || 'UAE'}
                onRestoreItem={handleRestoreItem}
                onRefreshLogs={fetchActivityLogs}
              />
            )}
            {activeTab === 'resources' && (
              <ResourceManager 
                personnel={personnel}
                onUpdatePersonnelStatus={handleUpdatePersonnelStatus}
                vehicles={vehicles}
                onUpdateVehicleStatus={handleUpdateVehicleStatus}
                isAdmin={currentUser.role === UserRole.ADMIN || (currentUser.permissions && currentUser.permissions.resources)}
                onDeletePersonnel={handleDeletePersonnel}
                onDeleteVehicle={handleDeleteVehicle}
                onAddPersonnel={handleAddPersonnel}
                onAddVehicle={handleAddVehicle}
                onEditPersonnel={handleEditPersonnel}
                onEditVehicle={handleEditVehicle}
                onLogActivity={logActivity}
              />
            )}
            {activeTab === 'capacity' && (
              <CapacityManager 
                settings={settings}
                onSetLimit={handleSetLimit}
                onSetWarehouseLimit={handleSetWarehouseLimit}
                onSetWarehouseDefaultCapacity={handleSetWarehouseDefaultCapacity}
                onToggleHoliday={handleToggleHoliday}
                isAdmin={currentUser.role === UserRole.ADMIN}
              />
            )}
            {activeTab === 'users' && (
              <UserManagement 
                users={systemUsers}
                onAddUser={handleAddSystemUser}
                onUpdateStatus={handleUpdateUserStatus}
                onUpdateUser={handleUpdateUser}
                onDeleteUser={handleDeleteUser}
                isAdmin={currentUser.role === UserRole.ADMIN}
                systemAlert={settings.system_alert}
                onUpdateSystemAlert={handleUpdateSystemAlert}
                jobs={jobs}
              />
            )}
            {activeTab === 'ai' && <AIPlanner jobs={jobs} />}
          </div>
        </main>
      </div>
    </div>
  );
};
export default App;
