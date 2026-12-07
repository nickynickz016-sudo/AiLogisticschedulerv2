
import React, { useState, useEffect, useRef } from 'react';
import { Search, Edit2, Save, X, Plus, Package, AlertTriangle, Loader2, Database, FileInput, ClipboardList, ChevronRight, Calculator, Truck, User, MapPin, RefreshCw, Trash2, Printer, ChevronDown, FileText, FileDown, Calendar, Info, CheckCircle2, BarChart2, RotateCcw, FileSpreadsheet, History } from 'lucide-react';
import { supabase, fetchAllJobsFromDb } from '../supabaseClient';
import { InventoryItem, Job, JobCostSheet, CostSheetItem, UserProfile, UserRole, InventoryConsumption, InventoryPriceHistory, BranchCode, BRANCHES, getBranchDetails } from '../types';
import { formatJobNoForExcel, getCleanJobNo } from '../utils';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import * as XLSX from 'xlsx';

interface InventoryProps {
  jobs?: Job[]; // Made optional to support standalone usage if needed, but required for costing
  users?: UserProfile[];
  logo?: string;
  isReadOnly?: boolean;
  onlyFinalAssessment?: boolean;
  initialSelectedJobId?: string;
  activeBranch?: BranchCode;
  currentUser?: UserProfile;
  isAdmin?: boolean;
  onLogActivity?: (action_type: string, entity_type: string, entity_id: string, details: string, entity_title?: string, previous_data?: any, new_data?: any) => void;
}

export const Inventory: React.FC<InventoryProps> = ({ 
  jobs = [], 
  users = [], 
  logo, 
  isReadOnly = false, 
  onlyFinalAssessment = false,
  initialSelectedJobId,
  activeBranch = 'UAE',
  currentUser,
  isAdmin = false,
  onLogActivity
}) => {
  const canReversePurchase = isAdmin || currentUser?.role === UserRole.ADMIN;
  const [viewMode, setViewMode] = useState<'inventory' | 'costing'>(initialSelectedJobId ? 'costing' : 'inventory');
  
  // --- Inventory Master State ---
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false); // New state for save operation
  const [filter, setFilter] = useState('');
  
  // Edit State
  const [editingId, setEditingId] = useState<number | null>(null);
  const [itemToDelete, setItemToDelete] = useState<number | null>(null);
  const [editCode, setEditCode] = useState<string>('');
  const [editPrice, setEditPrice] = useState<string>('');
  const [editOpeningStock, setEditOpeningStock] = useState<string>('');
  const [editCriticalStock, setEditCriticalStock] = useState<string>('');
  const [editDescription, setEditDescription] = useState<string>('');
  const [editUnit, setEditUnit] = useState<string>('PCS');
  const [editIsOutsource, setEditIsOutsource] = useState<boolean>(false);
  const [editVendorName, setEditVendorName] = useState<string>('');
  const [editOutsourceType, setEditOutsourceType] = useState<string>('');
  const [editTruckSchedule, setEditTruckSchedule] = useState<string>('');
  const [editLocation, setEditLocation] = useState<string>('');

  // Add Item State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItem, setNewItem] = useState({
    code: '',
    description: '',
    unit: 'PCS',
    price: 0,
    opening_stock: 0,
    critical_stock: 10,
    is_outsource: false,
    vendor_name: '',
    outsource_type: '',
    truck_schedule: '',
    location: ''
  });

  // Outsource Helpers
  const [vendors, setVendors] = useState<string[]>(['AH Technical', 'Noor', 'Writer Relocations']);
  const [showAddVendorInput, setShowAddVendorInput] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');

  const outsourceTypes = ['Packer', 'Helpers', 'Handyman', 'Overtime', 'Machine (forklift)', 'Truck (3 ton)', 'Truck (5 ton)', 'Truck (10 ton)'];
  const locations = ['Sharjah', 'Abu Dhabi', 'Dubai', 'Ras Al Khaimah', 'Fujairah'];

  // Purchase State
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [selectedItemForPurchase, setSelectedItemForPurchase] = useState<InventoryItem | null>(null);
  const [purchaseQty, setPurchaseQty] = useState<string>('');
  const [purchaseDate, setPurchaseDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [purchases, setPurchases] = useState<Record<number, any[]>>({});
  const [showPurchaseHistory, setShowPurchaseHistory] = useState<number | null>(null);
  
  // Purchase Reversal State (Admin only)
  const [reversePurchaseTarget, setReversePurchaseTarget] = useState<{ purchase: any; item: InventoryItem } | null>(null);
  const [isReversingPurchase, setIsReversingPurchase] = useState(false);
  const [showAllPurchasesModal, setShowAllPurchasesModal] = useState(false);
  const [purchaseSearchTerm, setPurchaseSearchTerm] = useState('');
  
  // Report State
  const [reportStartDate, setReportStartDate] = useState<string>(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [reportEndDate, setReportEndDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [costingStartDate, setCostingStartDate] = useState<string>(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [costingEndDate, setCostingEndDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [isExporting, setIsExporting] = useState(false);

  // Monthly Stock Report State & Target Month Selection
  const [showMonthlyReportModal, setShowMonthlyReportModal] = useState(false);
  const [selectedReportMonth, setSelectedReportMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  // Third-Party Vendor Labour Report State
  const [showLabourReportModal, setShowLabourReportModal] = useState(false);
  const [selectedLabourVendor, setSelectedLabourVendor] = useState<string>('ALL');
  const [labourModalLoading, setLabourModalLoading] = useState(false);
  const [labourRawSources, setLabourRawSources] = useState<{
    sheets: any[];
    knownJobs: Job[];
    importSheets: any[];
  } | null>(null);

  const availableLabourVendors = React.useMemo(() => {
    const vendorMap = new Map<string, string>();
    items
      .filter(i => i.is_outsource && i.vendor_name && i.vendor_name.trim() !== '')
      .forEach(i => {
        const name = i.vendor_name!.trim();
        const key = name.toLowerCase();
        if (!vendorMap.has(key)) vendorMap.set(key, name);
      });
    vendors.forEach(v => {
      const name = (v || '').trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (!vendorMap.has(key)) vendorMap.set(key, name);
    });
    return Array.from(vendorMap.values()).sort((a, b) => a.localeCompare(b));
  }, [items, vendors]);

  const formatMonthLabel = (ymString: string) => {
    if (!ymString || !ymString.includes('-')) return '';
    const [y, m] = ymString.split('-').map(Number);
    const d = new Date(y, m - 1, 1);
    return d.toLocaleString('default', { month: 'long', year: 'numeric' });
  };

  const getRecentMonthsList = () => {
    const result: Array<{ label: string; value: string; isCurrent: boolean }> = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleString('default', { month: 'long', year: 'numeric' });
      result.push({
        label: i === 0 ? `Current Month (${label})` : label,
        value,
        isCurrent: i === 0
      });
    }
    return result;
  };

  // Price History State
  const [showPriceModal, setShowPriceModal] = useState<number | null>(null);
  const [newPrice, setNewPrice] = useState<number>(0);
  const [priceEffectiveDate, setPriceEffectiveDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [priceHistory, setPriceHistory] = useState<Record<number, InventoryPriceHistory[]>>({});

  // Confirmation Modals
  const [showDeleteSheetConfirm, setShowDeleteSheetConfirm] = useState(false);
  const [genericConfirm, setGenericConfirm] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // --- Cost Sheet State ---
  const [selectedJobId, setSelectedJobId] = useState<string>(initialSelectedJobId || '');
  const [allJobSheets, setAllJobSheets] = useState<JobCostSheet[]>([]);
  const [currentSheet, setCurrentSheet] = useState<JobCostSheet | null>(null);
  const [costingStage, setCostingStage] = useState<'Issued' | 'Returned' | 'Final'>('Issued');
  const [searchMaterial, setSearchMaterial] = useState('');
  const [sheetLoading, setSheetLoading] = useState(false); // Loading state for specific sheet
  const [jobFilterCategory, setJobFilterCategory] = useState<'all' | 'schedule' | 'warehouse'>('all');
  
  // Job Search State
  const [jobSearchTerm, setJobSearchTerm] = useState('');
  const [showJobSuggestions, setShowJobSuggestions] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryData, setSummaryData] = useState<any[]>([]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialSelectedJobId) {
      setViewMode('costing');
      setSelectedJobId(initialSelectedJobId);
      const j = jobs.find(job => job.id === initialSelectedJobId);
      if (j) {
        setJobSearchTerm(`${j.id} - ${j.shipper_name || j.activity_name || ''}`);
      } else {
        setJobSearchTerm(initialSelectedJobId);
      }
    }
  }, [initialSelectedJobId, jobs]);

  // Smart Multi-Tier Job Resolution Helper
  const findJobForSheet = (sheetJobId: string, candidateJobs: Job[] = []): Job | undefined => {
    if (!sheetJobId) return undefined;
    const raw = sheetJobId.trim();
    
    // 1. Direct ID match
    let found = candidateJobs.find(j => j.id === raw);
    if (found) return found;

    // 2. Base ID match (before '#' e.g. #sub or #day)
    const baseSheetId = raw.split('#')[0].trim();
    found = candidateJobs.find(j => j.id === baseSheetId || (j.id && j.id.split('#')[0].trim() === baseSheetId));
    if (found) return found;

    // 3. Clean Job No (strips day suffixes like -D1, -Day 1, #day1)
    const cleanSheetNo = getCleanJobNo(raw);
    found = candidateJobs.find(j => getCleanJobNo(j.id) === cleanSheetNo);
    if (found) return found;

    // 4. Formatted Job No (strips AE-, day suffixes)
    const fmtSheetNo = formatJobNoForExcel(raw);
    if (fmtSheetNo) {
      found = candidateJobs.find(j => formatJobNoForExcel(j.id) === fmtSheetNo);
      if (found) return found;
    }

    // 5. Case-insensitive & normalized match
    const lowerFmt = (fmtSheetNo || '').toLowerCase();
    const lowerClean = cleanSheetNo.toLowerCase();
    found = candidateJobs.find(j => 
      (j.id && j.id.toLowerCase() === raw.toLowerCase()) ||
      (formatJobNoForExcel(j.id).toLowerCase() === lowerFmt) ||
      (getCleanJobNo(j.id).toLowerCase() === lowerClean)
    );

    return found;
  };

  const getShipperDisplayName = (job?: any, sheet?: any): string => {
    if (job) {
      const candidate = job.shipper_name || job.activity_name || job.client_name || job.client || job.consignee || job.customer_name || job.name || job.shipper;
      if (candidate && typeof candidate === 'string' && candidate.trim() !== '' && candidate.trim().toUpperCase() !== 'N/A') {
        return candidate.trim();
      }
    }
    if (sheet) {
      const sheetCandidate = sheet.shipper_name || sheet.client_name || sheet.consignee || sheet.customer_name || sheet.activity_name;
      if (sheetCandidate && typeof sheetCandidate === 'string' && sheetCandidate.trim() !== '' && sheetCandidate.trim().toUpperCase() !== 'N/A') {
        return sheetCandidate.trim();
      }
    }
    return 'N/A';
  };

  const fetchSummary = async () => {
    setIsSaving(true);
    try {
      let sheetQuery = supabase.from('job_cost_sheets').select('*');
      if (activeBranch) {
        sheetQuery = activeBranch === 'UAE'
          ? sheetQuery.or('branch.eq.UAE,branch.is.null')
          : sheetQuery.eq('branch', activeBranch);
      }
      let { data, error } = await sheetQuery;
      
      if (error && (error.message?.includes('branch') || error.code === '42703')) {
        const fallback = await supabase.from('job_cost_sheets').select('*');
        if (fallback.data) {
          data = fallback.data.filter((s: any) => (s.branch || 'UAE') === activeBranch);
          error = null;
        }
      }
      if (error) throw error;

      // Query database jobs and import clearance to build complete lookup list
      let impQuery = supabase.from('import_clearance_cost_sheets').select('*');
      if (activeBranch) {
        impQuery = activeBranch === 'UAE'
          ? impQuery.or('branch.eq.UAE,branch.is.null')
          : impQuery.eq('branch', activeBranch);
      }
      let { data: importClearanceSheets, error: impErr } = await impQuery;
      if (impErr && (impErr.message?.includes('branch') || impErr.code === '42703')) {
        const impFb = await supabase.from('import_clearance_cost_sheets').select('*');
        if (impFb.data) importClearanceSheets = impFb.data.filter((s: any) => (s.branch || 'UAE') === activeBranch);
      }

      const [{ data: dbJobs }] = await Promise.all([
        fetchAllJobsFromDb(activeBranch)
      ]);

      const allKnownJobs: Job[] = [...(jobs || [])];
      if (dbJobs && dbJobs.length > 0) {
        dbJobs.forEach((dj: any) => {
          if (!allKnownJobs.some(j => j.id === dj.id)) {
            allKnownJobs.push(dj);
          }
        });
      }
      
      const summary = (data || []).map(sheet => {
        const job = findJobForSheet(sheet.job_id, allKnownJobs);
        let displayName = getShipperDisplayName(job, sheet);
        
        if (displayName === 'N/A' && importClearanceSheets) {
          const matchingImport = importClearanceSheets.find((ic: any) => 
            ic.job_id === sheet.job_id || 
            getCleanJobNo(ic.job_id || '') === getCleanJobNo(sheet.job_id) || 
            formatJobNoForExcel(ic.job_id || '') === formatJobNoForExcel(sheet.job_id)
          );
          if (matchingImport?.consignee || matchingImport?.shipper_name) {
            displayName = (matchingImport.consignee || matchingImport.shipper_name).trim();
          }
        }

        const categoryName = job?.is_warehouse_activity ? 'Warehouse Area' : (sheet.job_category || '-');
        return {
          jobId: sheet.job_id,
          shipperName: displayName,
          cbm: sheet.cbm || job?.volume_cbm || 0,
          category: categoryName,
          isWarehouse: job?.is_warehouse_activity || false,
          totalCost: sheet.total_cost || 0
        };
      });
      
      setSummaryData(summary);
      setShowSummaryModal(true);
    } catch (error: any) {
      setNotification({ message: "Failed to load summary: " + error.message, type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const fetchInventory = async () => {
    setLoading(true);
    let query = supabase
      .from('inventory_items')
      .select('*')
      .order('id', { ascending: true });
    
    if (activeBranch) {
      query = activeBranch === 'UAE'
        ? query.or('branch.eq.UAE,branch.is.null')
        : query.eq('branch', activeBranch);
    }

    let { data, error } = await query;
    
    if (error && (error.message?.includes('branch') || error.code === '42703')) {
      const fb = await supabase.from('inventory_items').select('*').order('id', { ascending: true });
      if (fb.data) {
        data = fb.data.filter((i: any) => (i.branch || 'UAE') === activeBranch);
        error = null;
      }
    }
    
    if (error) {
      console.error('Error fetching inventory:', error);
      setNotification({ message: 'Failed to load inventory data', type: 'error' });
    } else {
      setItems(data || []);
      // Fetch purchases for all items
      fetchPurchases();
    }
    setLoading(false);
  };

  const fetchPurchases = async () => {
    const { data: pData, error: pError } = await supabase
      .from('inventory_purchases')
      .select('*')
      .order('purchase_date', { ascending: false });
    
    const { data: phData, error: phError } = await supabase
      .from('inventory_price_history')
      .select('*')
      .order('effective_date', { ascending: false });

    if (pError) {
      console.error('Error fetching purchases:', pError);
    } else {
      const grouped = (pData || []).reduce((acc: any, p: any) => {
        if (!acc[p.inventory_id]) acc[p.inventory_id] = [];
        acc[p.inventory_id].push(p);
        return acc;
      }, {});
      setPurchases(grouped);
    }

    if (phError) {
        console.error('Error fetching price history:', phError);
    } else {
        const grouped = (phData || []).reduce((acc: any, ph: any) => {
            if (!acc[ph.inventory_id]) acc[ph.inventory_id] = [];
            acc[ph.inventory_id].push(ph);
            return acc;
        }, {});
        setPriceHistory(grouped);
    }
  };

  const fetchVendors = async () => {
    try {
      const { data, error } = await supabase.from('vendors').select('name').order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        const fetchedNames = data.map((v: any) => v.name);
        setVendors(prev => Array.from(new Set([...prev, ...fetchedNames])));
      }
    } catch (err) {
      console.log('Vendors fetch note:', err);
    }
  };

  useEffect(() => {
    fetchInventory();
    fetchVendors();
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowJobSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const fetchCostSheet = async (jobId: string, targetSheetId?: string) => {
    setSheetLoading(true);
    const baseJobId = jobId.split('#')[0];

    const { data, error } = await supabase
      .from('job_cost_sheets')
      .select('*')
      .or(`job_id.eq.${baseJobId},job_id.like.${baseJobId}#%`);
    
    if (error && error.code !== 'PGRST116') {
        console.error("Error fetching cost sheet:", error);
    }

    const availableSheets: JobCostSheet[] = (data && data.length > 0)
      ? data.sort((a, b) => a.job_id.localeCompare(b.job_id, undefined, { numeric: true }))
      : [];
    
    setAllJobSheets(availableSheets);

    let activeData: JobCostSheet | undefined;
    if (targetSheetId) {
      activeData = availableSheets.find(s => s.job_id === targetSheetId);
    }
    if (!activeData && availableSheets.length > 0) {
      activeData = availableSheets[0];
    }

    // Merge Logic: Combine Master Inventory with Saved Data
    const mergedItems: CostSheetItem[] = items.map(masterItem => {
        const savedItem = activeData?.items?.find((i: any) => i.inventory_id === masterItem.id);
        
        if (savedItem) {
            return {
                ...savedItem,
                code: masterItem.code,
                description: masterItem.description,
                price: masterItem.price,
                unit: masterItem.unit,
                is_outsource: masterItem.is_outsource,
                vendor_name: masterItem.vendor_name,
                outsource_type: masterItem.outsource_type,
                truck_schedule: masterItem.truck_schedule,
                location: masterItem.location
            };
        } else {
            return {
                inventory_id: masterItem.id,
                code: masterItem.code,
                description: masterItem.description,
                unit: masterItem.unit,
                price: masterItem.price,
                issued_qty: 0,
                returned_qty: 0,
                is_outsource: masterItem.is_outsource,
                vendor_name: masterItem.vendor_name,
                outsource_type: masterItem.outsource_type,
                truck_schedule: masterItem.truck_schedule,
                location: masterItem.location
            };
        }
    });

    if (activeData) {
        setCurrentSheet({ ...activeData, items: mergedItems, manual_items: activeData.manual_items || [] });
        
        if (onlyFinalAssessment) {
            setCostingStage('Final');
        } else if (activeData.status === 'Finalized') {
            setCostingStage('Final');
        } else if (activeData.status === 'Returned') {
            setCostingStage('Returned');
        } else {
            setCostingStage('Issued');
        }
    } else {
        setCurrentSheet({
            job_id: baseJobId,
            items: mergedItems,
            manual_items: [],
            status: 'Issued',
            total_cost: 0
        });
        setCostingStage(onlyFinalAssessment ? 'Final' : 'Issued');
    }
    setSheetLoading(false);
  };

  const handleCreateNewSheet = () => {
    if (!selectedJobId) return;
    const baseJobId = selectedJobId.split('#')[0];
    const sheetCount = allJobSheets.length;
    const nextSheetId = sheetCount === 0 ? `${baseJobId}#2` : `${baseJobId}#${sheetCount + 1}`;

    const mergedItems: CostSheetItem[] = items.map(masterItem => ({
        inventory_id: masterItem.id,
        code: masterItem.code,
        description: masterItem.description,
        unit: masterItem.unit,
        price: masterItem.price,
        issued_qty: 0,
        returned_qty: 0,
        is_outsource: masterItem.is_outsource,
        vendor_name: masterItem.vendor_name,
        outsource_type: masterItem.outsource_type,
        truck_schedule: masterItem.truck_schedule,
        location: masterItem.location
    }));

    const newSheet: JobCostSheet = {
        job_id: nextSheetId,
        items: mergedItems,
        manual_items: [],
        status: 'Issued',
        total_cost: 0
    };

    setAllJobSheets(prev => [...prev, newSheet]);
    setCurrentSheet(newSheet);
    setCostingStage('Issued');
    setNotification({ message: `Created new Cost Sheet Set (${nextSheetId}). Fill in items and save.`, type: 'success' });
  };

  useEffect(() => {
    if (selectedJobId) {
        fetchCostSheet(selectedJobId);
        // Sync search term if ID is set programmatically
        const job = jobs.find(j => j.id === selectedJobId);
        if (job && jobSearchTerm === '') {
            setJobSearchTerm(`${job.id} - ${job.shipper_name}`);
        }
    } else {
        setCurrentSheet(null);
    }
  }, [selectedJobId, onlyFinalAssessment, items]); // Added items dependency so if master list loads later, sheet updates

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  // --- Inventory Functions ---

  const filteredItems = items.filter(item => 
    item.description.toLowerCase().includes(filter.toLowerCase()) ||
    (item.code && item.code.toLowerCase().includes(filter.toLowerCase()))
  );

  const startEditing = (item: InventoryItem) => {
    setEditingId(item.id);
    setEditCode(item.code || '');
    setEditPrice(item.price.toString());
    setEditOpeningStock(item.opening_stock.toString());
    setEditCriticalStock(item.critical_stock.toString());
    setEditDescription(item.description);
    setEditUnit(item.unit);
    setEditIsOutsource(item.is_outsource || false);
    setEditVendorName(item.vendor_name || '');
    setEditOutsourceType(item.outsource_type || '');
    setEditTruckSchedule(item.truck_schedule || '');
    setEditLocation(item.location || '');
  };

  const saveEdit = async (id: number) => {
    const item = items.find(i => i.id === id);
    if (!item) return;

    const newOpeningStock = parseInt(editOpeningStock) || 0;
    
    // If opening stock changed, we "lock in" and reset purchased_stock and stock
    const isLockingIn = newOpeningStock !== item.opening_stock;

    const { error } = await supabase
      .from('inventory_items')
      .update({
        code: editCode,
        description: editDescription,
        price: parseFloat(editPrice) || 0,
        opening_stock: newOpeningStock,
        unit: editUnit,
        critical_stock: parseInt(editCriticalStock) || 0,
        is_outsource: editIsOutsource,
        vendor_name: editVendorName,
        outsource_type: editOutsourceType,
        truck_schedule: editTruckSchedule,
        location: editLocation,
        // When locking in, we reset stock to opening_stock and purchased_stock to 0
        stock: isLockingIn ? newOpeningStock : item.stock,
        purchased_stock: isLockingIn ? 0 : item.purchased_stock,
      })
      .eq('id', id);

    if (error) {
      setNotification({ message: `Error updating item: ${error.message}`, type: 'error' });
    } else {
      if (isLockingIn) {
        // If we reset purchased_stock, we should probably delete purchase history or mark it as "archived"
        // For now, let's just keep it but it won't be counted in the current purchased_stock field
        // Actually, it's better to just keep everything and calculate purchased_stock from the table
        // but the user wants a simple "Purchased stocks added on the opening stocks".
      }
      setEditingId(null);
      fetchInventory();
    }
  };

  const handleAddPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItemForPurchase || !purchaseQty) return;

    const qty = parseInt(purchaseQty);
    const { error: purchaseError } = await supabase
      .from('inventory_purchases')
      .insert([{
        inventory_id: selectedItemForPurchase.id,
        quantity: qty,
        purchase_date: purchaseDate
      }]);

    if (purchaseError) {
      setNotification({ message: `Error adding purchase: ${purchaseError.message}`, type: 'error' });
      return;
    }

    // Update item stock and purchased_stock
    const { error: itemError } = await supabase
      .from('inventory_items')
      .update({
        purchased_stock: selectedItemForPurchase.purchased_stock + qty,
        stock: selectedItemForPurchase.stock + qty
      })
      .eq('id', selectedItemForPurchase.id);

    if (itemError) {
      setNotification({ message: `Error updating stock: ${itemError.message}`, type: 'error' });
    } else {
      setShowPurchaseModal(false);
      setSelectedItemForPurchase(null);
      setPurchaseQty('');
      fetchInventory();
    }
  };

  const handleExecutePurchaseReversal = async () => {
    if (!reversePurchaseTarget) return;
    const { purchase, item } = reversePurchaseTarget;
    setIsReversingPurchase(true);

    try {
      const qty = Number(purchase.quantity) || 0;
      const currentItem = items.find(i => Number(i.id) === Number(item.id)) || item;
      const newPurchasedStock = Math.max(0, (Number(currentItem.purchased_stock) || 0) - qty);
      const newStock = Math.max(0, (Number(currentItem.stock) || 0) - qty);

      // 1. Delete purchase record from inventory_purchases
      const { error: delError } = await supabase
        .from('inventory_purchases')
        .delete()
        .eq('id', purchase.id);

      if (delError) {
        throw new Error(`Failed to delete purchase record: ${delError.message}`);
      }

      // 2. Update stock & purchased_stock in inventory_items
      const { error: itemError } = await supabase
        .from('inventory_items')
        .update({
          purchased_stock: newPurchasedStock,
          stock: newStock
        })
        .eq('id', currentItem.id);

      if (itemError) {
        throw new Error(`Failed to update item stock: ${itemError.message}`);
      }

      // 3. Log activity
      if (onLogActivity) {
        onLogActivity(
          'REVERSE_PURCHASE',
          'INVENTORY',
          String(currentItem.id),
          `Admin ${currentUser?.name || 'Admin'} reversed purchase #${purchase.id} of ${qty} ${currentItem.unit || 'units'} for "${currentItem.description}". Stock reduced from ${currentItem.stock} to ${newStock}, Purchased Stock: ${currentItem.purchased_stock} to ${newPurchasedStock}.`,
          currentItem.description,
          { stock: currentItem.stock, purchased_stock: currentItem.purchased_stock, purchase },
          { stock: newStock, purchased_stock: newPurchasedStock }
        );
      }

      setNotification({
        message: `Purchase of ${qty} units successfully reversed for "${currentItem.description}". Stock updated.`,
        type: 'success'
      });

      setReversePurchaseTarget(null);
      await fetchInventory();
      await fetchPurchases();
    } catch (err: any) {
      console.error('Error reversing purchase:', err);
      setNotification({
        message: `Error reversing purchase: ${err.message || 'Operation failed'}`,
        type: 'error'
      });
    } finally {
      setIsReversingPurchase(false);
    }
  };

  const handleExportExcel = async () => {
    if (items.length === 0) {
        setNotification({ message: "No inventory items found to export.", type: 'error' });
        return;
    }

    setIsExporting(true);
    try {
        // 1. Fetch Job Cost Sheets in Date Range (based on packing_date)
        const { data: rangeSheets, error: sError } = await supabase
            .from('job_cost_sheets')
            .select('items, packing_date')
            .gte('packing_date', reportStartDate)
            .lte('packing_date', reportEndDate);

        if (sError) throw sError;

        // 2. Aggregate Consumption from Sheets
        const consumptionMap = new Map<number, number>();
        (rangeSheets || []).forEach(sheet => {
            if (sheet.items && Array.isArray(sheet.items)) {
                sheet.items.forEach((item: any) => {
                    const invId = Number(item.inventory_id);
                    const consumed = (Number(item.issued_qty) || 0) - (Number(item.returned_qty) || 0);
                    if (consumed !== 0) {
                        const current = consumptionMap.get(invId) || 0;
                        consumptionMap.set(invId, current + consumed);
                    }
                });
            }
        });

        // 3. Fetch Purchases in Date Range (for reference)
        const { data: rangePurchases, error: pError } = await supabase
            .from('inventory_purchases')
            .select('*')
            .gte('purchase_date', reportStartDate)
            .lte('purchase_date', reportEndDate);

        if (pError) throw pError;

        // 4. Prepare Report Data
        const reportData = items
            .map(item => {
                const totalConsumedInRange = consumptionMap.get(item.id) || 0;
                
                if (totalConsumedInRange === 0) return null;

                const totalPurchasedInRange = (rangePurchases || [])
                    .filter(p => Number(p.inventory_id) === Number(item.id))
                    .reduce((sum, p) => sum + Number(p.quantity), 0);

                const lifetimeConsumed = (Number(item.opening_stock || 0) + Number(item.purchased_stock || 0)) - Number(item.stock || 0);
                const closingStockPeriod = Math.max(0, (Number(item.opening_stock || 0) + totalPurchasedInRange) - totalConsumedInRange);

                return {
                    'Item Code': item.code || '-',
                    'Description': item.description,
                    'Unit': item.unit,
                    'Current Rate (Master)': item.price,
                    'Opening Stock (1st of Period)': item.opening_stock,
                    'Total Purchased (Period)': totalPurchasedInRange,
                    'Consumed Qty (Period)': totalConsumedInRange,
                    'Consumed Value (Period)': (totalConsumedInRange * item.price).toFixed(2),
                    'Closing Stock (End of Period)': closingStockPeriod,
                    'Stock Remaining (Live)': item.stock,
                    'Lifetime Consumed (UI)': lifetimeConsumed
                };
            })
            .filter(row => row !== null);

        if (reportData.length === 0) {
            setNotification({ message: "No consumption found in the selected date range. Please check the 'Packing Date' in your cost sheets.", type: 'error' });
            return;
        }

        // 5. Generate Excel
        const worksheet = XLSX.utils.json_to_sheet(reportData);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Inventory Report");

        // Set column widths
        const wscols = [
            {wch: 15}, // Item Code
            {wch: 40}, // Description
            {wch: 10}, // Unit
            {wch: 15}, // Current Rate
            {wch: 22}, // Opening Stock (1st of Period)
            {wch: 20}, // Total Purchased
            {wch: 20}, // Consumed Qty
            {wch: 20}, // Consumed Value
            {wch: 22}, // Closing Stock (End of Period)
            {wch: 18}, // Stock Remaining (Live)
            {wch: 20}  // Lifetime Consumed
        ];
        worksheet['!cols'] = wscols;

        // Use write and Blob to trigger download
        const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
        const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `Inventory_Report_${reportStartDate}_to_${reportEndDate}.xlsx`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        setNotification({ message: "Excel report exported successfully.", type: 'success' });
    } catch (error: any) {
        console.error("Excel Export Failed:", error);
        setNotification({ message: "Failed to generate report. Error: " + error.message, type: 'error' });
    } finally {
        setIsExporting(false);
    }
  };

  const handleExportMonthlyStockReport = async (targetMonthOverride?: string) => {
    if (items.length === 0) {
      setNotification({ message: "No inventory items found to export.", type: 'error' });
      return;
    }

    setIsExporting(true);
    try {
      // 1. Determine Target Month and Year
      // Priority: targetMonthOverride -> selectedReportMonth -> reportStartDate -> current month
      const monthInput = targetMonthOverride || selectedReportMonth || (reportStartDate ? reportStartDate.substring(0, 7) : '');
      let targetYear: number;
      let targetMonth: number; // 1 to 12

      if (monthInput && monthInput.includes('-')) {
        const parts = monthInput.split('-');
        targetYear = parseInt(parts[0], 10);
        targetMonth = parseInt(parts[1], 10);
      } else {
        const now = new Date();
        targetYear = now.getFullYear();
        targetMonth = now.getMonth() + 1;
      }

      // Opening date: 1st of the month (00:00)
      const firstOfMonth = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
      // Closing date: End of the month (last calendar day, 23:59)
      const lastDayOfMonth = new Date(targetYear, targetMonth, 0).getDate();
      const endOfMonth = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(lastDayOfMonth).padStart(2, '0')}`;
      const monthDateObj = new Date(targetYear, targetMonth - 1, 1);
      const monthLabel = monthDateObj.toLocaleString('default', { month: 'long', year: 'numeric' });

      // 2. Fetch all Job Cost Sheets
      const { data: allSheets, error: sError } = await supabase
        .from('job_cost_sheets')
        .select('job_id, packing_date, items, manual_items');

      if (sError) throw sError;

      // 3. Fetch all Purchases
      const { data: allPurchases, error: pError } = await supabase
        .from('inventory_purchases')
        .select('*');

      if (pError) throw pError;

      // Pre-calculate per-item purchases and consumptions
      const purchasesBeforeMap = new Map<number, number>();
      const purchasesInMonthMap = new Map<number, number>();
      const purchasesAfterMap = new Map<number, number>();

      (allPurchases || []).forEach(p => {
        const invId = Number(p.inventory_id);
        const qty = Number(p.quantity) || 0;
        const pDate = p.purchase_date || '';

        if (pDate && pDate < firstOfMonth) {
          purchasesBeforeMap.set(invId, (purchasesBeforeMap.get(invId) || 0) + qty);
        } else if (pDate && pDate > endOfMonth) {
          purchasesAfterMap.set(invId, (purchasesAfterMap.get(invId) || 0) + qty);
        } else {
          purchasesInMonthMap.set(invId, (purchasesInMonthMap.get(invId) || 0) + qty);
        }
      });

      const consumptionBeforeMap = new Map<number, number>();
      const consumptionInMonthMap = new Map<number, number>();
      const consumptionAfterMap = new Map<number, number>();
      const jobConsumptionList: any[] = [];

      (allSheets || []).forEach(sheet => {
        const pDate = sheet.packing_date || '';
        const inMonth = pDate >= firstOfMonth && pDate <= endOfMonth;

        if (sheet.items && Array.isArray(sheet.items)) {
          sheet.items.forEach((item: any) => {
            const invId = Number(item.inventory_id);
            const consumed = Math.max(0, (Number(item.issued_qty) || 0) - (Number(item.returned_qty) || 0));
            if (consumed > 0) {
              if (pDate && pDate < firstOfMonth) {
                consumptionBeforeMap.set(invId, (consumptionBeforeMap.get(invId) || 0) + consumed);
              } else if (pDate && pDate > endOfMonth) {
                consumptionAfterMap.set(invId, (consumptionAfterMap.get(invId) || 0) + consumed);
              } else if (inMonth) {
                consumptionInMonthMap.set(invId, (consumptionInMonthMap.get(invId) || 0) + consumed);

                jobConsumptionList.push({
                  'Job No.': formatJobNoForExcel(sheet.job_id || ''),
                  'Packing Date': pDate,
                  'Item Code': item.code || '-',
                  'Description': item.description,
                  'Quantity Used': consumed,
                  'Unit Price': Number(Number(item.price || 0).toFixed(2)),
                  'Total Cost': Number((consumed * Number(item.price || 0)).toFixed(2))
                });
              }
            }
          });
        }
      });

      // 4. Calculate Beginning of Month Stock & End of Month Stock for every material
      let grandTotalOpeningStock = 0;
      let grandTotalPurchased = 0;
      let grandTotalAvailable = 0;
      let grandTotalConsumed = 0;
      let grandTotalClosingStock = 0;
      let grandTotalOpeningValue = 0;
      let grandTotalPurchasedValue = 0;
      let grandTotalConsumedValue = 0;
      let grandTotalClosingValue = 0;

      const beginColName = `Beginning of Month Stock (01/${String(targetMonth).padStart(2, '0')}/${targetYear})`;
      const endColName = `End of Month Stock (${String(lastDayOfMonth).padStart(2, '0')}/${String(targetMonth).padStart(2, '0')}/${targetYear})`;

      const balanceSheetData: any[] = items.map((item, idx) => {
        const invId = Number(item.id);
        const rate = Number(item.price || 0);

        const purchasedInMonth = purchasesInMonthMap.get(invId) || 0;
        const consumedInMonth = consumptionInMonthMap.get(invId) || 0;
        const consumedAfter = consumptionAfterMap.get(invId) || 0;
        const purchasedAfter = purchasesAfterMap.get(invId) || 0;

        const liveStock = Number(item.stock || 0);

        // Closing stock on end of month:
        // Live stock + (consumed after month) - (purchased after month)
        let closingStock = Math.max(0, liveStock + consumedAfter - purchasedAfter);
        
        // Opening stock on 1st of month:
        // Closing stock (End) - Purchased in month + Consumed in month
        let openingStock = Math.max(0, closingStock - purchasedInMonth + consumedInMonth);

        // Double check against item.opening_stock if item has no prior transactions
        if (purchasesBeforeMap.get(invId) === undefined && consumptionBeforeMap.get(invId) === undefined && openingStock === 0 && (item.opening_stock || 0) > 0 && purchasedInMonth === 0 && consumedInMonth === 0) {
          openingStock = Number(item.opening_stock);
          closingStock = openingStock;
        }

        const totalAvailable = openingStock + purchasedInMonth;
        const openingValue = Number((openingStock * rate).toFixed(2));
        const purchasedValue = Number((purchasedInMonth * rate).toFixed(2));
        const consumedValue = Number((consumedInMonth * rate).toFixed(2));
        const closingValue = Number((closingStock * rate).toFixed(2));

        grandTotalOpeningStock += openingStock;
        grandTotalPurchased += purchasedInMonth;
        grandTotalAvailable += totalAvailable;
        grandTotalConsumed += consumedInMonth;
        grandTotalClosingStock += closingStock;
        grandTotalOpeningValue += openingValue;
        grandTotalPurchasedValue += purchasedValue;
        grandTotalConsumedValue += consumedValue;
        grandTotalClosingValue += closingValue;

        const isCritical = closingStock <= (item.critical_stock || 0);

        return {
          'No.': idx + 1,
          'Item Code': item.code || '-',
          'Material Description': item.description,
          'Unit': item.unit || 'Pcs',
          'Unit Price (AED)': Number(rate.toFixed(2)),
          [beginColName]: openingStock,
          'Purchased Stock (During Month)': purchasedInMonth,
          'Total Available Stock': totalAvailable,
          'Consumed Stock (During Month)': consumedInMonth,
          [endColName]: closingStock,
          'Beginning Stock Value (AED)': openingValue,
          'Purchased Stock Value (AED)': purchasedValue,
          'Consumed Stock Value (AED)': consumedValue,
          'End of Month Stock Value (AED)': closingValue,
          'Critical Minimum Level': item.critical_stock || 0,
          'Stock Health Status': isCritical ? 'CRITICAL - REORDER' : 'HEALTHY'
        };
      });

      // Add Grand Total Row
      balanceSheetData.push({
        'No.': '',
        'Item Code': 'GRAND TOTAL',
        'Material Description': `All ${items.length} Materials Combined`,
        'Unit': '',
        'Unit Price (AED)': '',
        [beginColName]: grandTotalOpeningStock,
        'Purchased Stock (During Month)': grandTotalPurchased,
        'Total Available Stock': grandTotalAvailable,
        'Consumed Stock (During Month)': grandTotalConsumed,
        [endColName]: grandTotalClosingStock,
        'Beginning Stock Value (AED)': Number(grandTotalOpeningValue.toFixed(2)),
        'Purchased Stock Value (AED)': Number(grandTotalPurchasedValue.toFixed(2)),
        'Consumed Stock Value (AED)': Number(grandTotalConsumedValue.toFixed(2)),
        'End of Month Stock Value (AED)': Number(grandTotalClosingValue.toFixed(2)),
        'Critical Minimum Level': '',
        'Stock Health Status': ''
      });

      // Sheet 2: Executive Monthly Summary
      const summarySheetData = [
        { 'Metric': 'Report Title', 'Details': 'Monthly Inventory Beginning & Ending Stock Reconciliation' },
        { 'Metric': 'Hub / Branch', 'Details': `${BRANCHES[activeBranch]?.name || activeBranch} (${activeBranch})` },
        { 'Metric': 'Target Month', 'Details': monthLabel },
        { 'Metric': 'Beginning Date (1st of Month)', 'Details': `01/${String(targetMonth).padStart(2, '0')}/${targetYear} (${firstOfMonth})` },
        { 'Metric': 'Ending Date (End of Month)', 'Details': `${String(lastDayOfMonth).padStart(2, '0')}/${String(targetMonth).padStart(2, '0')}/${targetYear} (${endOfMonth})` },
        { 'Metric': 'Total Materials Managed', 'Details': items.length },
        { 'Metric': 'Total Beginning Stock Valuation', 'Details': `${grandTotalOpeningValue.toLocaleString(undefined, { minimumFractionDigits: 2 })} AED` },
        { 'Metric': 'Total Purchased Valuation (In Month)', 'Details': `${grandTotalPurchasedValue.toLocaleString(undefined, { minimumFractionDigits: 2 })} AED` },
        { 'Metric': 'Total Consumed Material Cost (In Month)', 'Details': `${grandTotalConsumedValue.toLocaleString(undefined, { minimumFractionDigits: 2 })} AED` },
        { 'Metric': 'Total End of Month Stock Valuation', 'Details': `${grandTotalClosingValue.toLocaleString(undefined, { minimumFractionDigits: 2 })} AED` },
        { 'Metric': 'Net Stock Value Variance', 'Details': `${(grandTotalClosingValue - grandTotalOpeningValue).toLocaleString(undefined, { minimumFractionDigits: 2 })} AED` },
        { 'Metric': 'Reconciliation Logic', 'Details': 'Beginning Stock + Purchases - Consumed = Ending Stock' },
        { 'Metric': 'Generated On', 'Details': new Date().toLocaleString() },
        { 'Metric': 'Generated By', 'Details': currentUser?.name || 'Administrator' }
      ];

      // Build Workbook
      const workbook = XLSX.utils.book_new();

      // 1. Monthly Stock Balance Sheet
      const worksheet1 = XLSX.utils.json_to_sheet(balanceSheetData);
      worksheet1['!cols'] = [
        { wch: 6 },  // No.
        { wch: 15 }, // Item Code
        { wch: 38 }, // Material Description
        { wch: 10 }, // Unit
        { wch: 16 }, // Unit Price (AED)
        { wch: 30 }, // Beginning of Month Stock
        { wch: 24 }, // Purchased Stock (During Month)
        { wch: 22 }, // Total Available Stock
        { wch: 24 }, // Consumed Stock (During Month)
        { wch: 30 }, // End of Month Stock
        { wch: 22 }, // Beginning Stock Value (AED)
        { wch: 22 }, // Purchased Stock Value (AED)
        { wch: 22 }, // Consumed Stock Value (AED)
        { wch: 22 }, // End of Month Stock Value (AED)
        { wch: 16 }, // Critical Level
        { wch: 22 }  // Stock Health
      ];
      XLSX.utils.book_append_sheet(workbook, worksheet1, "Monthly Stock Balance");

      // 2. Executive Summary Sheet
      const worksheet2 = XLSX.utils.json_to_sheet(summarySheetData);
      worksheet2['!cols'] = [
        { wch: 35 },
        { wch: 45 }
      ];
      XLSX.utils.book_append_sheet(workbook, worksheet2, "Executive Summary");

      // 3. Operational Consumption Details
      if (jobConsumptionList.length > 0) {
        const worksheet3 = XLSX.utils.json_to_sheet(jobConsumptionList);
        worksheet3['!cols'] = [
          { wch: 18 }, // Job No.
          { wch: 15 }, // Packing Date
          { wch: 15 }, // Item Code
          { wch: 35 }, // Description
          { wch: 16 }, // Quantity Used
          { wch: 14 }, // Unit Price
          { wch: 16 }  // Total Cost
        ];
        XLSX.utils.book_append_sheet(workbook, worksheet3, "Job Consumption Details");
      }

      // Download file
      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Monthly_Stock_Report_${activeBranch || 'UAE'}_${targetYear}_${String(targetMonth).padStart(2, '0')}.xlsx`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

      setNotification({
        message: `Monthly Stock Report exported for ${monthLabel} (Beginning: 01/${String(targetMonth).padStart(2, '0')} to End: ${String(lastDayOfMonth).padStart(2, '0')}/${String(targetMonth).padStart(2, '0')}).`,
        type: 'success'
      });
    } catch (error: any) {
      console.error("Monthly Stock Report Export Failed:", error);
      setNotification({ message: "Failed to generate monthly report: " + error.message, type: 'error' });
    } finally {
      setIsExporting(false);
    }
  };

  const sanitizeExcelSheetName = (rawName: string, usedNames: Set<string>): string => {
    const cleaned = (rawName || 'Vendor')
      .replace(/[\\/?*[\]:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Vendor';
    let candidate = cleaned.slice(0, 31);
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
      const tag = ` (${suffix})`;
      candidate = `${cleaned.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
      suffix += 1;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
  };

  const fetchLabourReportSources = async () => {
    const sheetQueryBase = supabase.from('job_cost_sheets').select('job_id, packing_date, items, branch');
    let sheetQuery = sheetQueryBase;
    if (activeBranch) {
      sheetQuery = activeBranch === 'UAE'
        ? sheetQuery.or('branch.eq.UAE,branch.is.null')
        : sheetQuery.eq('branch', activeBranch);
    }
    const firstSheetRes = await sheetQuery;
    let branchSheets: Array<{ job_id: any; packing_date: any; items: any; branch?: any }> | null = firstSheetRes.data;
    let sError = firstSheetRes.error;
    if (sError && (sError.message?.includes('branch') || sError.code === '42703')) {
      const fallback = await supabase.from('job_cost_sheets').select('job_id, packing_date, items');
      branchSheets = fallback.data || [];
      sError = fallback.error;
    }
    if (sError) throw sError;

    let impQuery = supabase.from('import_clearance_cost_sheets').select('job_id, consignee, shipper_name, branch');
    if (activeBranch) {
      impQuery = activeBranch === 'UAE'
        ? impQuery.or('branch.eq.UAE,branch.is.null')
        : impQuery.eq('branch', activeBranch);
    }
    const firstImpRes = await impQuery;
    let importClearanceSheets: Array<{ job_id: any; consignee: any; shipper_name: any; branch?: any }> | null = firstImpRes.data;
    const impErr = firstImpRes.error;
    if (impErr && (impErr.message?.includes('branch') || impErr.code === '42703')) {
      const impFallback = await supabase.from('import_clearance_cost_sheets').select('job_id, consignee, shipper_name');
      importClearanceSheets = impFallback.data || [];
    }

    const { data: dbJobs } = await fetchAllJobsFromDb(activeBranch);
    const allKnownJobs: Job[] = [...(jobs || [])];
    if (dbJobs && dbJobs.length > 0) {
      dbJobs.forEach((dj: any) => {
        if (!allKnownJobs.some(j => j.id === dj.id)) {
          allKnownJobs.push(dj);
        }
      });
    }

    const sources = {
      sheets: branchSheets || [],
      knownJobs: allKnownJobs,
      importSheets: importClearanceSheets || []
    };
    setLabourRawSources(sources);
    return sources;
  };

  interface LabourManpowerLine {
    manpowerName: string;
    unit: string;
    qtyUsed: number;
    rate: number;
    totalAmount: number;
  }

  interface LabourJobGroup {
    jobNo: string;
    shipperName: string;
    packingDate: string;
    manpowerMap: Map<string, LabourManpowerLine>;
    jobTotalQty: number;
    jobTotalAmount: number;
  }

  interface LabourVendorGroup {
    vendorName: string;
    jobsMap: Map<string, LabourJobGroup>;
    manpowerSummaryMap: Map<string, LabourManpowerLine>;
    totalQty: number;
    totalAmount: number;
  }

  const buildLabourReportData = (
    sources: { sheets: any[]; knownJobs: Job[]; importSheets: any[] },
    vendorFilter: string,
    startDate: string,
    endDate: string
  ) => {
    const masterItemMap = new Map<number, InventoryItem>();
    items.forEach(it => masterItemMap.set(Number(it.id), it));

    const vendorsMap = new Map<string, LabourVendorGroup>();
    const normalizedFilter = (vendorFilter || 'ALL').trim().toLowerCase();

    (sources.sheets || []).forEach((sheet: any) => {
      const job = findJobForSheet(sheet.job_id, sources.knownJobs);
      const sheetDate = sheet.packing_date || job?.job_date || '';

      if (startDate && (!sheetDate || sheetDate < startDate)) return;
      if (endDate && (!sheetDate || sheetDate > endDate)) return;

      const rawJobNo = job?.id || sheet.job_id || '';
      const cleanJobNo = formatJobNoForExcel(rawJobNo) || getCleanJobNo(rawJobNo) || rawJobNo || '-';

      let shipperName = getShipperDisplayName(job, sheet);
      if (shipperName === 'N/A' && sources.importSheets) {
        const matchingImport = sources.importSheets.find((ic: any) =>
          ic.job_id === sheet.job_id ||
          getCleanJobNo(ic.job_id || '') === getCleanJobNo(sheet.job_id) ||
          formatJobNoForExcel(ic.job_id || '') === cleanJobNo
        );
        if (matchingImport?.consignee || matchingImport?.shipper_name) {
          shipperName = (matchingImport.consignee || matchingImport.shipper_name).trim();
        }
      }

      if (!Array.isArray(sheet.items)) return;

      sheet.items.forEach((sheetItem: any) => {
        const masterItem = masterItemMap.get(Number(sheetItem.inventory_id));
        const isOutsource = Boolean(sheetItem.is_outsource ?? masterItem?.is_outsource);
        if (!isOutsource) return;

        const consumed = Math.max(0, (Number(sheetItem.issued_qty) || 0) - (Number(sheetItem.returned_qty) || 0));
        if (consumed <= 0) return;

        const vendorName = (masterItem?.vendor_name || sheetItem.vendor_name || 'Unspecified Vendor').trim();
        const vendorKey = vendorName.toLowerCase();
        if (normalizedFilter !== 'all' && vendorKey !== normalizedFilter) return;

        const manpowerName = (
          masterItem?.description ||
          sheetItem.description ||
          masterItem?.outsource_type ||
          sheetItem.outsource_type ||
          'Outsource Manpower'
        ).trim();
        const unit = (masterItem?.unit || sheetItem.unit || 'HR').trim();
        const rate = Number(masterItem?.price ?? sheetItem.price ?? 0);
        const totalAmount = Number((consumed * rate).toFixed(2));

        if (!vendorsMap.has(vendorKey)) {
          vendorsMap.set(vendorKey, {
            vendorName,
            jobsMap: new Map<string, LabourJobGroup>(),
            manpowerSummaryMap: new Map<string, LabourManpowerLine>(),
            totalQty: 0,
            totalAmount: 0
          });
        }
        const vendorGroup = vendorsMap.get(vendorKey)!;

        const jobKey = cleanJobNo.toLowerCase();
        if (!vendorGroup.jobsMap.has(jobKey)) {
          vendorGroup.jobsMap.set(jobKey, {
            jobNo: cleanJobNo,
            shipperName,
            packingDate: sheetDate || '-',
            manpowerMap: new Map<string, LabourManpowerLine>(),
            jobTotalQty: 0,
            jobTotalAmount: 0
          });
        }
        const jobGroup = vendorGroup.jobsMap.get(jobKey)!;
        if (shipperName !== 'N/A' && jobGroup.shipperName === 'N/A') {
          jobGroup.shipperName = shipperName;
        }

        const mpKey = `${manpowerName.toLowerCase()}__${rate}`;
        const existingJobMp = jobGroup.manpowerMap.get(mpKey);
        if (existingJobMp) {
          existingJobMp.qtyUsed += consumed;
          existingJobMp.totalAmount = Number((existingJobMp.totalAmount + totalAmount).toFixed(2));
        } else {
          jobGroup.manpowerMap.set(mpKey, {
            manpowerName,
            unit,
            qtyUsed: consumed,
            rate,
            totalAmount
          });
        }

        jobGroup.jobTotalQty += consumed;
        jobGroup.jobTotalAmount = Number((jobGroup.jobTotalAmount + totalAmount).toFixed(2));

        const existingVendorMp = vendorGroup.manpowerSummaryMap.get(mpKey);
        if (existingVendorMp) {
          existingVendorMp.qtyUsed += consumed;
          existingVendorMp.totalAmount = Number((existingVendorMp.totalAmount + totalAmount).toFixed(2));
        } else {
          vendorGroup.manpowerSummaryMap.set(mpKey, {
            manpowerName,
            unit,
            qtyUsed: consumed,
            rate,
            totalAmount
          });
        }

        vendorGroup.totalQty += consumed;
        vendorGroup.totalAmount = Number((vendorGroup.totalAmount + totalAmount).toFixed(2));
      });
    });

    return Array.from(vendorsMap.values()).sort((a, b) => a.vendorName.localeCompare(b.vendorName));
  };

  const openLabourReportModal = async () => {
    if (!selectedLabourVendor || (selectedLabourVendor !== 'ALL' && !availableLabourVendors.some(v => v.toLowerCase() === selectedLabourVendor.toLowerCase()))) {
      const preferredVendor = availableLabourVendors.find(v => !v.toLowerCase().includes('writer relocations')) || availableLabourVendors[0] || 'ALL';
      setSelectedLabourVendor(preferredVendor);
    }
    setShowLabourReportModal(true);
    setLabourModalLoading(true);
    try {
      await fetchLabourReportSources();
    } catch (err: any) {
      console.error('Failed to preload labour data:', err);
      setNotification({ message: 'Failed to load labour cost sheet data: ' + (err?.message || err), type: 'error' });
    } finally {
      setLabourModalLoading(false);
    }
  };

  const handleExportOutsourceExcel = async (vendorOverride?: string) => {
    if (items.length === 0) {
      setNotification({ message: "No inventory items found to export.", type: 'error' });
      return;
    }

    const targetVendor = vendorOverride ?? selectedLabourVendor ?? 'ALL';
    const currency = getBranchDetails(activeBranch || 'UAE').currency || 'AED';

    setIsExporting(true);
    try {
      const sources = await fetchLabourReportSources();
      const vendorGroups = buildLabourReportData(sources, targetVendor, reportStartDate, reportEndDate);

      if (vendorGroups.length === 0) {
        const vendorLabel = targetVendor === 'ALL' ? 'any third-party vendor' : `"${targetVendor}"`;
        setNotification({
          message: `No labour usage found for ${vendorLabel} between ${reportStartDate} and ${reportEndDate}.`,
          type: 'error'
        });
        return;
      }

      const workbook = XLSX.utils.book_new();
      const usedSheetNames = new Set<string>();
      const rateCol = `Rate (${currency})`;
      const totalCol = `Total Amount (${currency})`;

      const buildVendorWorksheetRows = (group: LabourVendorGroup) => {
        const rows: any[] = [];
        const sortedJobs = Array.from(group.jobsMap.values()).sort((a, b) => {
          const dateCmp = (a.packingDate || '').localeCompare(b.packingDate || '');
          return dateCmp !== 0 ? dateCmp : a.jobNo.localeCompare(b.jobNo, undefined, { numeric: true });
        });

        sortedJobs.forEach(jobGroup => {
          const mpLines = Array.from(jobGroup.manpowerMap.values()).sort((a, b) =>
            a.manpowerName.localeCompare(b.manpowerName)
          );

          mpLines.forEach((mp, idx) => {
            rows.push({
              'Third-Party Vendor': group.vendorName,
              'Job Number': idx === 0 ? jobGroup.jobNo : jobGroup.jobNo,
              'Shipper Name': jobGroup.shipperName,
              'Packing Date': jobGroup.packingDate,
              'Manpower Name': mp.manpowerName,
              'Unit': mp.unit,
              'Qty Used': mp.qtyUsed,
              [rateCol]: Number(mp.rate.toFixed(2)),
              [totalCol]: Number(mp.totalAmount.toFixed(2))
            });
          });

          rows.push({
            'Third-Party Vendor': group.vendorName,
            'Job Number': `Job Total - ${jobGroup.jobNo}`,
            'Shipper Name': jobGroup.shipperName,
            'Packing Date': jobGroup.packingDate,
            'Manpower Name': `Subtotal (${mpLines.length} ${mpLines.length === 1 ? 'role' : 'roles'})`,
            'Unit': '',
            'Qty Used': jobGroup.jobTotalQty,
            [rateCol]: '',
            [totalCol]: Number(jobGroup.jobTotalAmount.toFixed(2))
          });

          rows.push({
            'Third-Party Vendor': '',
            'Job Number': '',
            'Shipper Name': '',
            'Packing Date': '',
            'Manpower Name': '',
            'Unit': '',
            'Qty Used': '',
            [rateCol]: '',
            [totalCol]: ''
          });
        });

        rows.push({
          'Third-Party Vendor': group.vendorName,
          'Job Number': 'GRAND TOTAL',
          'Shipper Name': `${sortedJobs.length} ${sortedJobs.length === 1 ? 'Job' : 'Jobs'}`,
          'Packing Date': `${reportStartDate} to ${reportEndDate}`,
          'Manpower Name': `All ${group.vendorName} Manpower`,
          'Unit': '',
          'Qty Used': group.totalQty,
          [rateCol]: '',
          [totalCol]: Number(group.totalAmount.toFixed(2))
        });

        return rows;
      };

      const vendorSheetCols = [
        { wch: 24 }, // Third-Party Vendor
        { wch: 20 }, // Job Number
        { wch: 28 }, // Shipper Name
        { wch: 14 }, // Packing Date
        { wch: 40 }, // Manpower Name
        { wch: 10 }, // Unit
        { wch: 12 }, // Qty Used
        { wch: 14 }, // Rate
        { wch: 20 }  // Total Amount
      ];

      if (targetVendor === 'ALL') {
        const allVendorsSummaryRows = vendorGroups.map(vg => ({
          'Third-Party Vendor': vg.vendorName,
          'Jobs Count': vg.jobsMap.size,
          'Total Qty Used': vg.totalQty,
          [totalCol]: Number(vg.totalAmount.toFixed(2)),
          'Period': `${reportStartDate} to ${reportEndDate}`
        }));

        const combinedQty = vendorGroups.reduce((sum, vg) => sum + vg.totalQty, 0);
        const combinedAmount = Number(vendorGroups.reduce((sum, vg) => sum + vg.totalAmount, 0).toFixed(2));
        allVendorsSummaryRows.push({
          'Third-Party Vendor': 'GRAND TOTAL',
          'Jobs Count': vendorGroups.reduce((sum, vg) => sum + vg.jobsMap.size, 0),
          'Total Qty Used': combinedQty,
          [totalCol]: combinedAmount,
          'Period': `${reportStartDate} to ${reportEndDate}`
        });

        const summarySheetName = sanitizeExcelSheetName('All Vendors Summary', usedSheetNames);
        const summaryWs = XLSX.utils.json_to_sheet(allVendorsSummaryRows);
        summaryWs['!cols'] = [{ wch: 30 }, { wch: 14 }, { wch: 16 }, { wch: 22 }, { wch: 26 }];
        XLSX.utils.book_append_sheet(workbook, summaryWs, summarySheetName);

        vendorGroups.forEach(vg => {
          const rows = buildVendorWorksheetRows(vg);
          const ws = XLSX.utils.json_to_sheet(rows);
          ws['!cols'] = vendorSheetCols;
          const sheetName = sanitizeExcelSheetName(vg.vendorName, usedSheetNames);
          XLSX.utils.book_append_sheet(workbook, ws, sheetName);
        });
      } else {
        const vg = vendorGroups[0];
        const rows = buildVendorWorksheetRows(vg);
        const ws = XLSX.utils.json_to_sheet(rows);
        ws['!cols'] = vendorSheetCols;
        const sheetName = sanitizeExcelSheetName(vg.vendorName, usedSheetNames);
        XLSX.utils.book_append_sheet(workbook, ws, sheetName);

        const manpowerSummaryRows = Array.from(vg.manpowerSummaryMap.values())
          .sort((a, b) => a.manpowerName.localeCompare(b.manpowerName))
          .map(mp => ({
            'Third-Party Vendor': vg.vendorName,
            'Manpower Name': mp.manpowerName,
            'Unit': mp.unit,
            'Total Qty Used': mp.qtyUsed,
            [rateCol]: Number(mp.rate.toFixed(2)),
            [totalCol]: Number(mp.totalAmount.toFixed(2))
          }));

        manpowerSummaryRows.push({
          'Third-Party Vendor': vg.vendorName,
          'Manpower Name': 'GRAND TOTAL',
          'Unit': '',
          'Total Qty Used': vg.totalQty,
          [rateCol]: '' as any,
          [totalCol]: Number(vg.totalAmount.toFixed(2))
        });

        const mpSummarySheetName = sanitizeExcelSheetName('Manpower Summary', usedSheetNames);
        const mpSummaryWs = XLSX.utils.json_to_sheet(manpowerSummaryRows);
        mpSummaryWs['!cols'] = [{ wch: 26 }, { wch: 42 }, { wch: 10 }, { wch: 16 }, { wch: 14 }, { wch: 22 }];
        XLSX.utils.book_append_sheet(workbook, mpSummaryWs, mpSummarySheetName);
      }

      const safeVendorFile =
        targetVendor === 'ALL'
          ? `All_Vendors_${activeBranch || 'UAE'}`
          : targetVendor.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'Vendor';

      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8'
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Labour_Report_${safeVendorFile}_${reportStartDate}_to_${reportEndDate}.xlsx`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setNotification({
        message: targetVendor === 'ALL'
          ? `Exported separate Excel sheets for ${vendorGroups.length} third-party vendors!`
          : `Exported Labour Report for ${vendorGroups[0].vendorName}!`,
        type: 'success'
      });
      setShowLabourReportModal(false);
    } catch (error: any) {
      console.error("Export failed:", error);
      setNotification({ message: "Error exporting report: " + error.message, type: 'error' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportJobExcel = () => {
    if (!currentSheet || !currentSheet.items) {
      setNotification({ message: "No job data found to export.", type: 'error' });
      return;
    }

    const job = jobs.find(j => j.id === currentSheet.job_id);
    const rawJobNo = job?.id || currentSheet.job_id;
    const cleanJobNo = formatJobNoForExcel(rawJobNo);

    const reportData = currentSheet.items
      .filter(item => Number(item.issued_qty || 0) > 0) // Only include items with activity
      .map(item => {
        const consumed = Math.max(0, Number(item.issued_qty || 0) - Number(item.returned_qty || 0));
        const rate = Number(item.price || 0);
        return {
          'Job No.': cleanJobNo,
          'Packing Date': currentSheet.packing_date || '-',
          'Category': currentSheet.job_category || '-',
          'CBM': currentSheet.cbm || 0,
          'Item Code': item.code || '-',
          'Product Description': item.description,
          'Qty Consumed': consumed,
          'Rate': rate,
          'Qty Consumed X rate': (consumed * rate).toFixed(2)
        };
      });

    const manualReportData = (currentSheet.manual_items || []).map(mItem => ({
      'Job No.': cleanJobNo,
      'Packing Date': currentSheet.packing_date || '-',
      'Category': currentSheet.job_category || '-',
      'CBM': currentSheet.cbm || 0,
      'Item Code': 'MANUAL',
      'Product Description': mItem.description,
      'Qty Consumed': 1,
      'Rate': mItem.cost,
      'Qty Consumed X rate': mItem.cost.toFixed(2)
    }));

    const fullReportData = [...reportData, ...manualReportData];

    if (fullReportData.length === 0) {
      setNotification({ message: "No job data found to export.", type: 'error' });
      return;
    }

    const worksheet = XLSX.utils.json_to_sheet(fullReportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Job Costing Report");

    // Set column widths
    const wscols = [
      { wch: 15 }, // Job No.
      { wch: 15 }, // Packing Date
      { wch: 15 }, // Category
      { wch: 10 }, // CBM
      { wch: 15 }, // Item Code
      { wch: 40 }, // Product Description
      { wch: 15 }, // Qty Consumed
      { wch: 15 }, // Rate
      { wch: 20 }, // Total Cost
    ];
    worksheet['!cols'] = wscols;

    const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Job_Costing_${cleanJobNo || 'Export'}.xlsx`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
  };

  const handleExportAllJobCosting = async () => {
    setIsExporting(true);
    try {
      const [{ data: sheets, error: sError }, { data: dbJobs }, { data: importClearanceSheets }, { data: allPriceHistory }] = await Promise.all([
        supabase.from('job_cost_sheets').select('*'),
        fetchAllJobsFromDb(),
        supabase.from('import_clearance_cost_sheets').select('*'),
        supabase.from('inventory_price_history').select('*').order('effective_date', { ascending: false })
      ]);

      if (sError) throw sError;

      if (!sheets || sheets.length === 0) {
        setNotification({ message: "No job cost sheets found.", type: 'error' });
        return;
      }

      // Combine in-memory jobs prop with Supabase jobs database table
      const allKnownJobs: Job[] = [...(jobs || [])];
      if (dbJobs && dbJobs.length > 0) {
        dbJobs.forEach((dj: any) => {
          if (!allKnownJobs.some(j => j.id === dj.id)) {
            allKnownJobs.push(dj);
          }
        });
      }

      const reportData: any[] = [];

      // Data structure for the ready-pivot sheet (grouped by job number and material description)
      interface PivotMaterialItem {
        code: string;
        description: string;
        qty: number;
        rate: number;
        totalCost: number;
      }

      interface JobPivotGroup {
        jobNo: string;
        clientName: string;
        packingDate: string;
        category: string;
        cbm: number;
        materials: Map<string, PivotMaterialItem>;
        totalQty: number;
        totalCost: number;
      }

      const jobPivotMap = new Map<string, JobPivotGroup>();

      sheets.forEach((sheet: JobCostSheet) => {
        const job = findJobForSheet(sheet.job_id, allKnownJobs);
        const rawJobNo = job?.id || sheet.job_id;
        // Clean job number removing WH, AE, KSA, QAT and any day/part suffixes
        const cleanJobNo = formatJobNoForExcel(rawJobNo);
        
        let clientName = getShipperDisplayName(job, sheet);
        if (clientName === 'N/A' && importClearanceSheets) {
          const matchingImport = importClearanceSheets.find((ic: any) => 
            ic.job_id === sheet.job_id || 
            getCleanJobNo(ic.job_id || '') === getCleanJobNo(sheet.job_id) || 
            formatJobNoForExcel(ic.job_id || '') === cleanJobNo
          );
          if (matchingImport?.consignee || matchingImport?.shipper_name) {
            clientName = (matchingImport.consignee || matchingImport.shipper_name).trim();
          }
        }
        
        // Date of this job sheet
        const sheetDate = sheet.packing_date || job?.job_date || '';

        // Apply date range filter (if sheet has date)
        if (sheetDate) {
          if (costingStartDate && sheetDate < costingStartDate) return;
          if (costingEndDate && sheetDate > costingEndDate) return;
        }

        const category = sheet.job_category || (job?.is_warehouse_activity ? 'Warehouse' : job?.main_category) || '-';
        const cbm = sheet.cbm || job?.volume_cbm || 0;

        // Initialize or get JobPivotGroup for Sheet 2 ready-pivot
        if (!jobPivotMap.has(cleanJobNo)) {
          jobPivotMap.set(cleanJobNo, {
            jobNo: cleanJobNo,
            clientName,
            packingDate: sheetDate || '-',
            category,
            cbm,
            materials: new Map<string, PivotMaterialItem>(),
            totalQty: 0,
            totalCost: 0
          });
        }
        const jobGroup = jobPivotMap.get(cleanJobNo)!;
        if (clientName !== 'N/A' && jobGroup.clientName === 'N/A') {
          jobGroup.clientName = clientName;
        }

        // Standard Inventory Items
        (sheet.items || []).forEach((item: CostSheetItem) => {
          const consumed = Math.max(0, Number(item.issued_qty || 0) - Number(item.returned_qty || 0));
          if (consumed > 0) {
            const itemPrices = (allPriceHistory || []).filter(ph => Number(ph.inventory_id) === Number(item.inventory_id));
            const currentPrice = itemPrices[0]?.price || item.price;
            const previousPrice = itemPrices[1]?.price || '-';
            const changeDates = itemPrices.map(ph => ph.effective_date).join(', ');
            const cost = Number((consumed * Number(item.price || 0)).toFixed(2));

            // Detailed row for Sheet 1
            reportData.push({
              'Job No.': cleanJobNo,
              'Packing Date': sheetDate || '-',
              'Date Range': `${costingStartDate} to ${costingEndDate}`,
              'Client Name': clientName,
              'Category': category,
              'CBM': cbm,
              'Item Code': item.code || '-',
              'Product Description': item.description,
              'Qty Consumed': consumed,
              'Rate': Number(Number(item.price || 0).toFixed(2)),
              'Qty Consumed X rate': cost,
              'Previous Price': previousPrice,
              'Current Update Price': currentPrice,
              'Dates when it change': changeDates || 'No changes'
            });

            // Group by description for Sheet 2 ready-pivot
            const descKey = (item.description || 'Standard Material').trim();
            const existingMat = jobGroup.materials.get(descKey);
            if (existingMat) {
              existingMat.qty += consumed;
              existingMat.totalCost += cost;
              existingMat.rate = existingMat.qty > 0 ? Number((existingMat.totalCost / existingMat.qty).toFixed(2)) : Number(item.price || 0);
            } else {
              jobGroup.materials.set(descKey, {
                code: item.code || '-',
                description: descKey,
                qty: consumed,
                rate: Number(Number(item.price || 0).toFixed(2)),
                totalCost: cost
              });
            }
          }
        });

        // Manual Items
        (sheet.manual_items || []).forEach((mItem: any) => {
          const cost = Number(Number(mItem.cost || 0).toFixed(2));
          if (cost > 0 || (mItem.description && mItem.description.trim() !== '')) {
            const descKey = (mItem.description || 'Manual Item').trim();

            // Detailed row for Sheet 1
            reportData.push({
              'Job No.': cleanJobNo,
              'Packing Date': sheetDate || '-',
              'Date Range': `${costingStartDate} to ${costingEndDate}`,
              'Client Name': clientName,
              'Category': category,
              'CBM': cbm,
              'Item Code': 'MANUAL',
              'Product Description': descKey,
              'Qty Consumed': 1,
              'Rate': cost,
              'Qty Consumed X rate': cost,
              'Previous Price': '-',
              'Current Update Price': cost,
              'Dates when it change': 'Manual Item'
            });

            // Group by description for Sheet 2 ready-pivot
            const existingMat = jobGroup.materials.get(descKey);
            if (existingMat) {
              existingMat.qty += 1;
              existingMat.totalCost += cost;
              existingMat.rate = existingMat.qty > 0 ? Number((existingMat.totalCost / existingMat.qty).toFixed(2)) : cost;
            } else {
              jobGroup.materials.set(descKey, {
                code: 'MANUAL',
                description: descKey,
                qty: 1,
                rate: cost,
                totalCost: cost
              });
            }
          }
        });
      });

      if (reportData.length === 0) {
        setNotification({ 
          message: `No material consumption found between ${costingStartDate} and ${costingEndDate}.`, 
          type: 'error' 
        });
        return;
      }

      // Generate Ready Pivot sheet data (Sheet 2) and Flat Pivot data (Sheet 3)
      const pivotReportData: any[] = [];
      const flatPivotData: any[] = [];
      let grandTotalUsedMaterials = 0;
      let grandTotalMaterialsCost = 0;

      // Filter to jobs with consumed materials
      const activeJobGroups = Array.from(jobPivotMap.values()).filter(g => g.materials.size > 0);

      activeJobGroups.forEach(group => {
        let jobTotalQty = 0;
        let jobTotalCost = 0;
        const matList = Array.from(group.materials.values());

        // Sort materials alphabetically by description
        matList.sort((a, b) => a.description.localeCompare(b.description));

        // Rows for each material used on this 1 job number
        matList.forEach(mat => {
          jobTotalQty += mat.qty;
          jobTotalCost += mat.totalCost;

          const rowData = {
            'Job No.': group.jobNo,
            'Client Name': group.clientName,
            'Packing Date': group.packingDate,
            'Category': group.category,
            'Material Description': mat.description,
            'Item Code': mat.code,
            'Total Qty Used': mat.qty,
            'Unit Rate': Number(mat.rate.toFixed(2)),
            'Total Material Cost': Number(mat.totalCost.toFixed(2))
          };

          pivotReportData.push(rowData);
          flatPivotData.push(rowData);
        });

        grandTotalUsedMaterials += jobTotalQty;
        grandTotalMaterialsCost += jobTotalCost;

        // Subtotal row for this 1 job number showing number total of used materials and total cost
        pivotReportData.push({
          'Job No.': `Total - ${group.jobNo}`,
          'Client Name': group.clientName,
          'Packing Date': '',
          'Category': '',
          'Material Description': `Job Subtotal (${matList.length} ${matList.length === 1 ? 'material' : 'materials'})`,
          'Item Code': '',
          'Total Qty Used': jobTotalQty,
          'Unit Rate': '',
          'Total Material Cost': Number(jobTotalCost.toFixed(2))
        });

        // Blank row for clean visual separation between jobs
        pivotReportData.push({
          'Job No.': '',
          'Client Name': '',
          'Packing Date': '',
          'Category': '',
          'Material Description': '',
          'Item Code': '',
          'Total Qty Used': '',
          'Unit Rate': '',
          'Total Material Cost': ''
        });
      });

      // Append Grand Total Row at bottom of Sheet 2
      if (activeJobGroups.length > 0) {
        pivotReportData.push({
          'Job No.': 'GRAND TOTAL',
          'Client Name': `All Jobs Combined (${activeJobGroups.length} Jobs)`,
          'Packing Date': `${costingStartDate} to ${costingEndDate}`,
          'Category': '',
          'Material Description': 'All Materials Combined',
          'Item Code': '',
          'Total Qty Used': grandTotalUsedMaterials,
          'Unit Rate': '',
          'Total Material Cost': Number(grandTotalMaterialsCost.toFixed(2))
        });
      }

      const workbook = XLSX.utils.book_new();

      // Sheet 1: Detailed Materials Used
      const worksheet1 = XLSX.utils.json_to_sheet(reportData);
      worksheet1['!cols'] = [
        { wch: 15 }, // Job No.
        { wch: 15 }, // Packing Date
        { wch: 25 }, // Date Range
        { wch: 25 }, // Client Name
        { wch: 15 }, // Category
        { wch: 10 }, // CBM
        { wch: 15 }, // Item Code
        { wch: 40 }, // Product Description
        { wch: 15 }, // Qty Consumed
        { wch: 12 }, // Rate
        { wch: 20 }, // Qty Consumed X rate
        { wch: 15 }, // Previous Price
        { wch: 18 }, // Current Update Price
        { wch: 25 }  // Dates when it change
      ];
      XLSX.utils.book_append_sheet(workbook, worksheet1, "Materials Used");

      // Sheet 2: Ready Pivot (Job Material Pivot)
      const worksheet2 = XLSX.utils.json_to_sheet(pivotReportData);
      worksheet2['!cols'] = [
        { wch: 20 }, // Job No.
        { wch: 28 }, // Client Name
        { wch: 15 }, // Packing Date
        { wch: 18 }, // Category
        { wch: 42 }, // Material Description
        { wch: 15 }, // Item Code
        { wch: 18 }, // Total Qty Used
        { wch: 14 }, // Unit Rate
        { wch: 22 }  // Total Material Cost
      ];
      XLSX.utils.book_append_sheet(workbook, worksheet2, "Job Material Pivot");

      // Sheet 3: Flat Pivot Table Data Source
      const worksheet3 = XLSX.utils.json_to_sheet(flatPivotData);
      worksheet3['!cols'] = [
        { wch: 18 }, // Job No.
        { wch: 28 }, // Client Name
        { wch: 15 }, // Packing Date
        { wch: 18 }, // Category
        { wch: 42 }, // Material Description
        { wch: 15 }, // Item Code
        { wch: 18 }, // Total Qty Used
        { wch: 14 }, // Unit Rate
        { wch: 22 }  // Total Material Cost
      ];
      XLSX.utils.book_append_sheet(workbook, worksheet3, "Pivot Table Data");

      const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
      const blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Job_Costing_Materials_Used_${costingStartDate}_to_${costingEndDate}.xlsx`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);

    } catch (error: any) {
      console.error("Overall Job Costing Export Failed:", error);
      setNotification({ message: "Failed to generate overall report: " + error.message, type: 'error' });
    } finally {
      setIsExporting(false);
    }
  };

  const handleUpdatePrice = async () => {
    if (!showPriceModal) return;
    
    try {
        // 1. Add to history
        const { error: hError } = await supabase
            .from('inventory_price_history')
            .insert([{
                inventory_id: showPriceModal,
                price: newPrice,
                effective_date: priceEffectiveDate
            }]);
        
        if (hError) throw hError;

        // 2. Update main item price if effective date is today or past
        if (priceEffectiveDate <= new Date().toISOString().split('T')[0]) {
            const { error: iError } = await supabase
                .from('inventory_items')
                .update({ price: newPrice })
                .eq('id', showPriceModal);
            
            if (iError) throw iError;
        }

        setShowPriceModal(null);
        fetchInventory();
        setNotification({ message: "Price updated successfully!", type: 'success' });
    } catch (error: any) {
        setNotification({ message: "Error updating price: " + error.message, type: 'error' });
    }
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditCode('');
    setEditPrice('');
    setEditOpeningStock('');
    setEditCriticalStock('');
    setEditDescription('');
    setEditUnit('PCS');
    setEditIsOutsource(false);
    setEditVendorName('');
    setEditOutsourceType('');
    setEditTruckSchedule('');
    setEditLocation('');
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.description) {
        setNotification({ message: "Description is required", type: 'error' });
        return;
    }

    const { error } = await supabase
      .from('inventory_items')
      .insert([{
        code: newItem.code,
        branch: activeBranch || 'UAE',
        description: newItem.description,
        unit: newItem.unit,
        price: newItem.price,
        opening_stock: newItem.opening_stock,
        stock: newItem.opening_stock, // Initial stock is opening stock
        purchased_stock: 0,
        critical_stock: newItem.critical_stock,
        is_outsource: newItem.is_outsource,
        vendor_name: newItem.vendor_name,
        outsource_type: newItem.outsource_type,
        truck_schedule: newItem.truck_schedule,
        location: newItem.location
      }]);

    if (error) {
      setNotification({ message: `Error adding item: ${error.message}`, type: 'error' });
    } else {
      onLogActivity?.(
        'CREATE',
        'Inventory',
        newItem.code || newItem.description,
        `Added new inventory item "${newItem.description}" (${newItem.unit}, Price: ${newItem.price})`,
        newItem.description,
        null,
        newItem
      );
      setShowAddModal(false);
      setNewItem({ 
        code: '', 
        description: '', 
        unit: 'PCS', 
        price: 0, 
        opening_stock: 0, 
        critical_stock: 10,
        is_outsource: false,
        vendor_name: '',
        outsource_type: '',
        truck_schedule: '',
        location: ''
      });
      fetchInventory();
    }
  };

  const handleDeleteItem = (id: number) => {
    setItemToDelete(id);
  };

  const confirmDelete = async (id: number) => {
    console.log('Attempting to delete item with ID:', id);
    try {
      const { error, count } = await supabase
        .from('inventory_items')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Supabase delete error:', error);
        setNotification({ message: `Error deleting item: ${error.message}`, type: 'error' });
      } else {
        console.log('Delete operation completed. Rows affected:', count);
        const deletedItem = items.find(i => i.id === id);
        onLogActivity?.(
          'DELETE',
          'Inventory',
          String(id),
          `Deleted inventory item #${id} (${deletedItem?.description || 'N/A'})`,
          deletedItem?.description,
          deletedItem
        );
        setNotification({ message: 'Item deleted successfully from database', type: 'success' });
        fetchInventory();
      }
    } catch (err) {
      console.error('Unexpected error during delete:', err);
      setNotification({ message: 'An unexpected error occurred while deleting the item.', type: 'error' });
    } finally {
      setItemToDelete(null);
    }
  };

  const handleSeedDatabase = async () => {
    setGenericConfirm({
        title: "Import Default Items?",
        message: "This will import the standard packing material list into your database. Existing items will not be replaced. Continue?",
        onConfirm: async () => {
            setGenericConfirm(null);
            setLoading(true);
            try {
                const defaultItems = [
                    { code: 'PKG 10182', description: 'Small Carton 46 X 34 X 34', unit: 'PCS' },
                    { code: 'PKG 10183', description: 'Medium Carton 47 X 47 X 52', unit: 'PCS' },
                    { code: 'PKG 10184', description: 'Large Carton 47 X 47 X 77', unit: 'PCS' },
                    { code: 'PKG 10186', description: 'Flat Wardrobe 92 X 47 X 26', unit: 'PCS' },
                    { code: 'PKG 10193', description: 'Hanging Wardrobe 53 X 46 X 126', unit: 'PCS' },
                    { code: 'PKG 10190', description: '1 CBM BOX', unit: 'PCS' },
                    { code: 'PKG 10195', description: 'Cardboard Roll 130cmx20kg', unit: 'ROL' },
                    { code: 'PKG 10196', description: 'Hardboard Sheet 220x120', unit: 'PCS' },
                    { code: 'PKG 10207', description: 'Air Bubble Roll', unit: 'ROL' },
                    { code: 'PKG 10202', description: 'White Paper', unit: 'KGs' },
                    { code: 'PKG 10197', description: 'Polythene Roll (Plastic Roll)', unit: 'ROL' },
                    { code: 'PKG 100018', description: 'Shrink Wrap', unit: 'ROL' },
                    { code: 'PKG 10209', description: 'Masking Tape / Packing Tape', unit: 'PCS' },
                    { code: 'PKG 10214', description: '6 MM Ply HT', unit: 'EA' },
                    { code: 'PKG 10219', description: '1X4 Wood HT', unit: 'EA' },
                    { code: 'PKG 10224', description: '2X4 Wood HT', unit: 'EA' },
                    { code: 'PKG 10243', description: 'Silica gel', unit: 'PCS' },
                    { code: 'PKG 10192', description: 'Hanging Rod', unit: 'PCS' },
                    { code: '', description: 'White Soft Foam', unit: 'ROL' },
                    { code: '', description: 'Tools Box for all dismantled Hardware', unit: 'PCS' },
                    { code: '', description: 'Salvage carton', unit: 'PCS' },
                ];

                const itemsToInsert = defaultItems.map(item => ({
                    ...item,
                    opening_stock: 1000,
                    stock: 1000,
                    purchased_stock: 0,
                    critical_stock: 50,
                    price: parseFloat((Math.random() * 9 + 1).toFixed(2)) // Random price between 1.00 and 10.00
                }));

                const { error } = await supabase.from('inventory_items').insert(itemsToInsert);
                
                if (error) {
                    setNotification({ message: "Error importing data: " + error.message, type: 'error' });
                } else {
                    setNotification({ message: "Default items imported successfully!", type: 'success' });
                    fetchInventory();
                }
            } catch (error: any) {
                setNotification({ message: "Error importing data: " + error.message, type: 'error' });
            } finally {
                setLoading(false);
            }
        }
    });
  };

  // --- Costing Functions ---

  const selectJob = (job: Job) => {
    setSelectedJobId(job.id);
    const displayName = job.shipper_name || job.activity_name || 'Warehouse Activity';
    setJobSearchTerm(`${job.id} - ${displayName}`);
    setShowJobSuggestions(false);
  };

  const filteredJobs = jobs.filter(j => {
    if (j.is_transporter) return false;

    // Filter category
    if (jobFilterCategory === 'warehouse' && !j.is_warehouse_activity) return false;
    if (jobFilterCategory === 'schedule' && j.is_warehouse_activity) return false;

    const term = jobSearchTerm.toLowerCase();
    const matchId = j.id ? j.id.toLowerCase().includes(term) : false;
    const matchShipper = j.shipper_name ? j.shipper_name.toLowerCase().includes(term) : false;
    const matchActivity = j.activity_name ? j.activity_name.toLowerCase().includes(term) : false;
    const matchDesc = j.description ? j.description.toLowerCase().includes(term) : false;

    return matchId || matchShipper || matchActivity || matchDesc;
  });

  const updateSheetItem = (inventoryId: number, field: 'issued_qty' | 'returned_qty', value: number) => {
    if (!currentSheet) return;
    
    const updatedItems = currentSheet.items.map(item => {
        if (item.inventory_id === inventoryId) {
            return { ...item, [field]: value };
        }
        return item;
    });

    setCurrentSheet({ ...currentSheet, items: updatedItems });
  };

  const calculateTotalCost = () => {
    if (!currentSheet) return 0;
    const itemsCost = currentSheet.items.reduce((acc, item) => {
        const consumed = Math.max(0, item.issued_qty - item.returned_qty);
        return acc + (consumed * item.price);
    }, 0);
    const manualCost = (currentSheet.manual_items || []).reduce((acc, item) => acc + (item.cost || 0), 0);
    return itemsCost + manualCost;
  };

  const saveCostSheet = async () => {
    if (!currentSheet) return;
    setIsSaving(true);

    try {
        // 1. Fetch Previous Sheet State from DB to calculate differential
        const { data: previousSheetData } = await supabase
            .from('job_cost_sheets')
            .select('items')
            .eq('job_id', currentSheet.job_id)
            .single();
        
        const previousItems: CostSheetItem[] = previousSheetData ? previousSheetData.items : [];

        // 2. Build map of Consumption Changes
        // Map: InventoryID -> { oldNet: number, newNet: number, description: string }
        const changes = new Map<number, { oldNet: number, newNet: number, description: string }>();

        // A. Populate from Previous (What was already deducted)
        previousItems.forEach(item => {
            const net = (item.issued_qty || 0) - (item.returned_qty || 0);
            changes.set(item.inventory_id, { oldNet: net, newNet: 0, description: item.description });
        });

        // B. Populate from Current (What should be deducted now)
        currentSheet.items.forEach(item => {
            const net = (item.issued_qty || 0) - (item.returned_qty || 0);
            const entry = changes.get(item.inventory_id);
            if (entry) {
                entry.newNet = net;
            } else {
                changes.set(item.inventory_id, { oldNet: 0, newNet: net, description: item.description });
            }
        });

        // 3. Process Stock Updates (Differentials)
        let updatesMade = false;
        for (const [invId, { oldNet, newNet, description }] of changes.entries()) {
            const diff = newNet - oldNet; 
            // If diff > 0: Consumption increased -> Deduct from stock
            // If diff < 0: Consumption decreased -> Add to stock

            if (diff !== 0) {
                // Fetch fresh stock first
                const { data: masterItem } = await supabase
                    .from('inventory_items')
                    .select('stock')
                    .eq('id', invId)
                    .single();
                
                if (masterItem) {
                    const currentStock = Number(masterItem.stock);
                    const newStock = currentStock - diff; // Logic: Stock = Stock - ChangeInConsumption
                    
                    const { error: updateError } = await supabase
                        .from('inventory_items')
                        .update({ stock: newStock })
                        .eq('id', invId);
                        
                    if (updateError) {
                        console.error(`Failed to update stock for ${description}`, updateError);
                    } else {
                        updatesMade = true;
                        // 3.1 Log Consumption
                        if (diff > 0) {
                            await supabase
                                .from('inventory_consumption')
                                .insert([{
                                    inventory_id: invId,
                                    job_id: currentSheet.job_id,
                                    quantity: diff,
                                    consumption_date: new Date().toISOString().split('T')[0]
                                }]);
                        } else if (diff < 0) {
                            // If diff is negative, it means items were returned. 
                            // We can log a negative consumption or handle it as a return.
                            // For simplicity, we log the return as negative consumption.
                            await supabase
                                .from('inventory_consumption')
                                .insert([{
                                    inventory_id: invId,
                                    job_id: currentSheet.job_id,
                                    quantity: diff,
                                    consumption_date: new Date().toISOString().split('T')[0]
                                }]);
                        }
                    }
                }
            }
        }

        // 4. Save the Sheet
        // OPTIONAL: Filter out items with 0 issued/returned to save DB space, 
        // OR save everything to maintain full state. 
        // Saving everything ensures the full list structure is preserved for history.
        const status = costingStage === 'Final' ? 'Finalized' : costingStage === 'Returned' ? 'Returned' : 'Issued';
        
        // Let's filter slightly to clean up database but keep user intent
        // Ideally we save the full list if we want to show 0s next time without re-merging from master, 
        // BUT since we re-merge on fetchCostSheet anyway, we can strictly save only modified items to DB.
        // However, to keep it simple and less prone to sync errors, we'll save the items that have any activity.
        const itemsToSave = currentSheet.items.filter(i => i.issued_qty > 0 || i.returned_qty > 0);

        const targetJob = jobs.find(j => j.id === currentSheet.job_id || j.id === selectedJobId);
        const sheetBranch = targetJob?.branch || activeBranch || 'UAE';

        const payload = {
            job_id: currentSheet.job_id,
            branch: sheetBranch,
            items: itemsToSave,
            manual_items: currentSheet.manual_items || [],
            status: status,
            total_cost: calculateTotalCost(),
            packing_date: currentSheet.packing_date || null,
            cbm: currentSheet.cbm || 0,
            job_category: currentSheet.job_category || null
        };

        let { error: saveError } = await supabase
            .from('job_cost_sheets')
            .upsert(payload);

        if (saveError && (saveError.message.includes('branch') || saveError.message.includes('column'))) {
            const { branch, ...stripped } = payload;
            const { error: retryErr } = await supabase.from('job_cost_sheets').upsert(stripped);
            saveError = retryErr;
        }

        if (saveError) throw saveError;

        setNotification({ message: `Sheet (${currentSheet.job_id}) saved successfully! ${updatesMade ? 'Inventory stock has been updated.' : ''}`, type: 'success' });
        // Update local state to reflect status change
        setCurrentSheet({ ...currentSheet, status });
        await fetchCostSheet(selectedJobId, currentSheet.job_id);
        await fetchInventory(); // Refresh master list to show new stock levels

    } catch (error: any) {
        console.error("Save failed:", error);
        setNotification({ message: "Error saving sheet: " + error.message, type: 'error' });
    } finally {
        setIsSaving(false);
    }
  };

  const handleDeleteSheet = async () => {
    if (!currentSheet || !selectedJobId) return;
    setIsSaving(true);
    setShowDeleteSheetConfirm(false);

    try {
        const targetSheetId = currentSheet.job_id;
        // 1. Fetch Previous Sheet State from DB to check status and items
        const { data: previousSheetData, error: fetchError } = await supabase
            .from('job_cost_sheets')
            .select('items, status')
            .eq('job_id', targetSheetId)
            .single();
        
        if (fetchError && fetchError.code !== 'PGRST116') throw fetchError;

        if (previousSheetData) {
            // Revert Stock for all items that were previously saved
            if (previousSheetData.items && previousSheetData.items.length > 0) {
                const previousItems: CostSheetItem[] = previousSheetData.items;

                // 2. Revert Stock
                for (const item of previousItems) {
                    const netConsumed = (Number(item.issued_qty) || 0) - (Number(item.returned_qty) || 0);
                    if (netConsumed !== 0) {
                        const { data: masterItem } = await supabase
                            .from('inventory_items')
                            .select('stock')
                            .eq('id', item.inventory_id)
                            .single();
                        
                        if (masterItem) {
                            const newStock = Number(masterItem.stock) + netConsumed; // Add back consumption
                            await supabase
                                .from('inventory_items')
                                .update({ stock: newStock })
                                .eq('id', item.inventory_id);
                        }
                    }
                }

                // 3. Delete Consumption Logs
                await supabase
                    .from('inventory_consumption')
                    .delete()
                    .eq('job_id', targetSheetId);
            }

            // 4. Delete the Sheet
            const { error: deleteError } = await supabase
                .from('job_cost_sheets')
                .delete()
                .eq('job_id', targetSheetId);

            if (deleteError) throw deleteError;
        }

        setNotification({ message: `Cost sheet (${targetSheetId}) deleted successfully. Stock levels have been restored where applicable.`, type: 'success' });
        
        await fetchInventory();
        await fetchCostSheet(selectedJobId);

    } catch (error: any) {
        console.error("Delete failed:", error);
        setNotification({ message: "Error deleting sheet: " + error.message, type: 'error' });
    } finally {
        setIsSaving(false);
    }
  };

  const handleRedeductStock = async () => {
      setGenericConfirm({
          title: "Force Re-deduct Stock?",
          message: "Only use this if stock wasn't updated automatically. This will run the deduction logic again. Continue?",
          onConfirm: async () => {
              setGenericConfirm(null);
              await saveCostSheet();
          }
      });
  };

  const handleExportPDF = () => {
    if (!currentSheet || !selectedJobId) return;
    const job = jobs.find(j => j.id === selectedJobId);
    
    // LANDSCAPE MODE
    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 15;
    let yPos = 20;

    // Colors
    const colors = {
      textDark: [45, 55, 72], // Charcoal
      textLight: [113, 128, 150], // Muted Slate
      border: [226, 232, 240], // Very light gray border
      accent: [30, 41, 59], // Deep Slate
    };

    // --- Header ---
    if (logo) {
        try {
            const imgProps = doc.getImageProperties(logo);
            const ratio = imgProps.width / imgProps.height;
            let w = 50;
            let h = w / ratio;
            if (h > 25) { h = 25; w = h * ratio; }
            doc.addImage(logo, 'PNG', margin, 10, w, h);
        } catch (e) {
            console.error("Logo error", e);
        }
    }

    const branchDetails = getBranchDetails(activeBranch || 'UAE');

    doc.setFontSize(15);
    doc.setTextColor(colors.textDark[0], colors.textDark[1], colors.textDark[2]);
    doc.setFont("helvetica", "bold");
    doc.text(branchDetails.legal_name.toUpperCase(), margin + 60, 17);
    
    doc.setFontSize(9.5);
    doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
    doc.setFont("helvetica", "normal");
    doc.text(`JOB COSTING ASSESSMENT • ${branchDetails.name.toUpperCase()} HUB`, margin + 60, 23);
    doc.setFontSize(7.5);
    doc.text(`${branchDetails.address} • Tel: ${branchDetails.tel}`, margin + 60, 28);

    doc.setDrawColor(colors.border[0], colors.border[1], colors.border[2]);
    doc.line(margin, 35, pageWidth - margin, 35);

    yPos = 45;

    // --- Job Details (Horizontal Layout for Landscape) ---
    const addField = (label: string, value: string, x: number, y: number) => {
       doc.setFontSize(8);
       doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
       doc.setFont("helvetica", "bold");
       doc.text(label.toUpperCase(), x, y);
       
       doc.setFontSize(10);
       doc.setTextColor(colors.textDark[0], colors.textDark[1], colors.textDark[2]);
       doc.setFont("helvetica", "normal");
       doc.text(value || '—', x, y + 5);
    };

    const allVehicles: string[] = job?.vehicles && job.vehicles.length > 0
      ? job.vehicles
      : (job?.vehicle ? job.vehicle.split(',').map(v => v.trim()).filter(Boolean) : []);
    const buses = allVehicles.filter(v => /bus/i.test(v));
    const trucks = allVehicles.filter(v => !/bus/i.test(v));
    const crewAssigned = job?.writer_crew && job.writer_crew.length > 0 ? job.writer_crew.join(', ') : '-';
    const busAssigned = buses.length > 0 ? buses.join(', ') : '-';
    const truckAssigned = trucks.length > 0 ? trucks.join(', ') : '-';

    addField("Job Reference", selectedJobId, margin, yPos);
    addField("Client Name", job?.shipper_name || '', margin + 50, yPos);
    addField("Location", job?.location || '', margin + 120, yPos);
    addField("Date Generated", new Date().toLocaleDateString(), margin + 200, yPos);
    
    yPos += 14;
    addField("Team Leader", job?.team_leader || '-', margin, yPos);
    addField("Crew Assigned", crewAssigned, margin + 50, yPos);
    addField("Bus Assigned", busAssigned, margin + 120, yPos);
    addField("Truck Assigned", truckAssigned, margin + 200, yPos);

    yPos += 18;

    // --- Table ---
    // 1. Inventory Items Table
    const itemsToShow = currentSheet.items.filter(i => i.issued_qty > 0 || i.returned_qty > 0);
    const tableBody = itemsToShow.map(item => {
        const consumed = Math.max(0, item.issued_qty - item.returned_qty);
        const cost = consumed * item.price;
        return [
            item.code,
            item.description,
            item.unit,
            item.issued_qty,
            item.returned_qty,
            consumed,
            item.price.toFixed(2),
            cost.toFixed(2)
        ];
    });

    (doc as any).autoTable({
        startY: yPos,
        head: [['Code', 'Description', 'Unit', 'Issued', 'Return', 'Net', 'Rate', 'Total']],
        body: tableBody,
        margin: { left: margin, right: margin },
        headStyles: { 
            fillColor: [248, 250, 252], 
            textColor: colors.textDark, 
            fontStyle: 'bold', 
            fontSize: 9,
            lineWidth: { bottom: 0.1 },
            lineColor: colors.border,
            halign: 'left'
        }, 
        bodyStyles: { 
            textColor: colors.textDark,
            fontSize: 9,
            cellPadding: 4,
            valign: 'middle'
        },
        columnStyles: {
            0: { cellWidth: 40, halign: 'left' },
            1: { cellWidth: 'auto', halign: 'left' },
            2: { cellWidth: 25, halign: 'center' },
            3: { cellWidth: 25, halign: 'center', textColor: [37, 99, 235] },
            4: { cellWidth: 25, halign: 'center', textColor: [234, 88, 12] },
            5: { cellWidth: 25, halign: 'center', fontStyle: 'bold' },
            6: { cellWidth: 30, halign: 'right' },
            7: { cellWidth: 40, halign: 'right', fontStyle: 'bold', textColor: [5, 150, 105] }
        },
        theme: 'grid', 
        styles: {
            lineWidth: 0.1,
            lineColor: colors.border
        }
    });

    yPos = (doc as any).lastAutoTable.finalY + 10;

    // 2. Manual Items Table (If any)
    const manualItems = currentSheet.manual_items || [];
    if (manualItems.length > 0) {
        doc.setFontSize(10);
        doc.setTextColor(colors.textDark[0], colors.textDark[1], colors.textDark[2]);
        doc.setFont("helvetica", "bold");
        doc.text("MANUAL COST ITEMS", margin, yPos);
        yPos += 5;

        const manualBody = manualItems.map(m => [
            '—',
            m.description,
            '—',
            '1',
            '0',
            '1',
            m.cost.toFixed(2),
            m.cost.toFixed(2)
        ]);

        (doc as any).autoTable({
            startY: yPos,
            head: [['Code', 'Description', 'Unit', 'Qty', '—', 'Net', 'Rate', 'Total']],
            body: manualBody,
            margin: { left: margin, right: margin },
            headStyles: { fillColor: [241, 245, 249], textColor: colors.textDark, fontSize: 8 },
            bodyStyles: { fontSize: 8 },
            columnStyles: {
                0: { cellWidth: 40 },
                1: { cellWidth: 'auto' },
                2: { cellWidth: 25, halign: 'center' },
                3: { cellWidth: 25, halign: 'center' },
                4: { cellWidth: 25, halign: 'center' },
                5: { cellWidth: 25, halign: 'center' },
                6: { cellWidth: 30, halign: 'right' },
                7: { cellWidth: 40, halign: 'right', fontStyle: 'bold' }
            },
            theme: 'grid'
        });

        yPos = (doc as any).lastAutoTable.finalY + 10;
    }

    // --- Footer Totals ---
    if (yPos > doc.internal.pageSize.getHeight() - 40) {
        doc.addPage();
        yPos = 20;
    }

    const totalCost = calculateTotalCost();
    
    doc.setFillColor(30, 41, 59);
    doc.rect(pageWidth - margin - 100, yPos, 100, 15, 'F');
    
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.text("GRAND TOTAL", pageWidth - margin - 90, yPos + 10);
    
    doc.setFontSize(12);
    doc.text(`${totalCost.toFixed(2)} ${branchDetails.currency}`, pageWidth - margin - 15, yPos + 10, { align: 'right' });

    // Running footer
    doc.setFontSize(7.5);
    doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
    doc.setFont("helvetica", "normal");
    doc.text(`Writer Relocations (${branchDetails.name} Hub) • ${branchDetails.address}`, margin, doc.internal.pageSize.getHeight() - 8);

    doc.save(`JobCost_${activeBranch || 'UAE'}_${selectedJobId}.pdf`);
  }

  // New function for Master List PDF
  const handleExportMasterListPDF = () => {
    // LANDSCAPE MODE
    const doc = new jsPDF({ orientation: 'landscape' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 15;
    let yPos = 20;

    // Colors (Same as Job Costing)
    const colors = {
      textDark: [45, 55, 72], // Charcoal
      textLight: [113, 128, 150], // Muted Slate
      border: [226, 232, 240], // Very light gray border
      accent: [30, 41, 59], // Deep Slate
    };

    // --- Header ---
    if (logo) {
        try {
            const imgProps = doc.getImageProperties(logo);
            const ratio = imgProps.width / imgProps.height;
            let w = 50;
            let h = w / ratio;
            if (h > 25) { h = 25; w = h * ratio; }
            doc.addImage(logo, 'PNG', margin, 10, w, h);
        } catch (e) {
            console.error("Logo error", e);
        }
    }

    const branchDetails = getBranchDetails(activeBranch || 'UAE');

    doc.setFontSize(15);
    doc.setTextColor(colors.textDark[0], colors.textDark[1], colors.textDark[2]);
    doc.setFont("helvetica", "bold");
    doc.text(branchDetails.legal_name.toUpperCase(), margin + 60, 17);
    
    doc.setFontSize(9.5);
    doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
    doc.setFont("helvetica", "normal");
    doc.text(`INVENTORY MASTER LIST • ${branchDetails.name.toUpperCase()} HUB`, margin + 60, 23);
    doc.setFontSize(7.5);
    doc.text(`${branchDetails.address} • Tel: ${branchDetails.tel}`, margin + 60, 28);

    doc.setDrawColor(colors.border[0], colors.border[1], colors.border[2]);
    doc.line(margin, 35, pageWidth - margin, 35);

    yPos = 45;

    // --- Meta Data ---
    doc.setFontSize(8);
    doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
    doc.text(`Hub: ${branchDetails.name} (${branchDetails.code}) | Currency: ${branchDetails.currency}`, margin, yPos);
    doc.text(`Generated on: ${new Date().toLocaleDateString()}`, margin + 80, yPos);
    doc.text(`Total Items: ${filteredItems.length}`, margin + 140, yPos);

    yPos += 10;

    // --- Table ---
    const tableBody = filteredItems.map((item, index) => {
        return [
            index + 1,
            item.code || '-',
            item.description,
            item.unit,
            item.stock,
            item.critical_stock,
            item.price.toFixed(2)
        ];
    });

    (doc as any).autoTable({
        startY: yPos,
        head: [['SR#', 'Code', 'Description', 'Unit', 'Stock', 'Min. Level', `Price (${branchDetails.currency})`]],
        body: tableBody,
        margin: { left: margin, right: margin },
        headStyles: { 
            fillColor: [248, 250, 252], 
            textColor: colors.textDark, 
            fontStyle: 'bold', 
            fontSize: 9,
            lineWidth: { bottom: 0.1 },
            lineColor: colors.border,
            halign: 'left'
        }, 
        bodyStyles: { 
            textColor: colors.textDark,
            fontSize: 9,
            cellPadding: 4,
            valign: 'middle'
        },
        columnStyles: {
            0: { cellWidth: 15, halign: 'center' }, // SR#
            1: { cellWidth: 40, halign: 'left' },   // Code
            2: { cellWidth: 'auto', halign: 'left' }, // Description
            3: { cellWidth: 20, halign: 'center' }, // Unit
            4: { cellWidth: 25, halign: 'center', fontStyle: 'bold' }, // Stock
            5: { cellWidth: 25, halign: 'center', textColor: [234, 88, 12] }, // Min Level
            6: { cellWidth: 35, halign: 'right', fontStyle: 'bold', textColor: [5, 150, 105] } // Price
        },
        theme: 'grid',
        styles: {
            lineWidth: 0.1,
            lineColor: colors.border
        },
        didDrawPage: (data: any) => {
          doc.setFontSize(7.5);
          doc.setTextColor(colors.textLight[0], colors.textLight[1], colors.textLight[2]);
          doc.text(`Writer Relocations (${branchDetails.name} Hub) • ${branchDetails.address} • Page ${data.pageNumber}`, margin, doc.internal.pageSize.getHeight() - 8);
        }
    });

    doc.save(`Inventory_Master_${activeBranch || 'UAE'}_${new Date().toISOString().split('T')[0]}.pdf`);
  };

  // Filter materials for the Cost Sheet Table View
  const visibleSheetItems = currentSheet?.items.filter(i => 
    i.description.toLowerCase().includes(searchMaterial.toLowerCase()) || 
    (i.code && i.code.toLowerCase().includes(searchMaterial.toLowerCase()))
  ) || [];

  return (
    <div className="space-y-8 animate-in fade-in duration-500 pb-12">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <h2 className="text-2xl md:text-3xl font-black text-slate-800 tracking-tight uppercase">
            {viewMode === 'inventory' ? 'Inventory Control' : 'Job Costing'}
          </h2>
          <p className="text-[10px] md:text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">
            {viewMode === 'inventory' ? 'Packing material consumption & stock' : 'Material issuance & appraisal'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
            {viewMode === 'inventory' && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm w-full lg:w-auto">
                <div className="flex items-center gap-2 px-3 sm:border-r border-slate-100 py-1 sm:py-0 flex-wrap">
                    <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                    <input 
                        type="date" 
                        value={reportStartDate}
                        onChange={(e) => setReportStartDate(e.target.value)}
                        className="text-[10px] font-black text-slate-600 outline-none bg-transparent cursor-pointer"
                        title="Start Date (1st of Month)"
                    />
                    <span className="text-slate-300 text-[10px] font-bold">to</span>
                    <input 
                        type="date" 
                        value={reportEndDate}
                        onChange={(e) => setReportEndDate(e.target.value)}
                        className="text-[10px] font-black text-slate-600 outline-none bg-transparent cursor-pointer"
                        title="End Date (Month End)"
                    />
                    <div className="hidden xl:flex items-center gap-1 pl-1">
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0];
                          const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0];
                          setReportStartDate(start);
                          setReportEndDate(end);
                        }}
                        className="text-[9px] font-bold text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        This Month
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const now = new Date();
                          const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0];
                          const end = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0];
                          setReportStartDate(start);
                          setReportEndDate(end);
                        }}
                        className="text-[9px] font-bold text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        Last Month
                      </button>
                    </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button 
                      onClick={handleExportExcel}
                      disabled={isExporting}
                      title="Export consumption & stock period report on Excel"
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-emerald-600 text-white px-3.5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all disabled:opacity-50 active:scale-95 shadow-lg shadow-emerald-100 cursor-pointer"
                  >
                      {isExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileDown className="w-3 h-3" />}
                      <span>Export</span>
                  </button>
                  <button 
                      onClick={() => setShowMonthlyReportModal(true)}
                      disabled={isExporting}
                      title="Select month to download Beginning (1st) and End of Month stock report"
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-indigo-600 text-white px-3.5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-indigo-700 transition-all disabled:opacity-50 active:scale-95 shadow-lg shadow-indigo-100 cursor-pointer"
                  >
                      {isExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                      <span>Monthly Stock</span>
                  </button>
                  <button 
                      onClick={openLabourReportModal}
                      disabled={isExporting}
                      title="Select third-party vendor to download separate Excel labour report"
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-blue-600 text-white px-3.5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-blue-700 transition-all disabled:opacity-50 active:scale-95 shadow-lg shadow-blue-100 cursor-pointer"
                  >
                      {isExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <ClipboardList className="w-3 h-3" />}
                      <span>Labour</span>
                  </button>
                  <button 
                      onClick={() => setShowAllPurchasesModal(true)}
                      title="View all purchase records and manage reversals"
                      className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-slate-900 text-white px-3.5 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-slate-800 transition-all active:scale-95 shadow-md shadow-slate-900/10 cursor-pointer"
                  >
                      <History className="w-3.5 h-3.5 text-indigo-400" />
                      <span>Purchases Log</span>
                  </button>
                </div>
              </div>
            )}

            {viewMode === 'costing' && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm w-full lg:w-auto">
                <div className="flex items-center gap-2 px-3 sm:border-r border-slate-100 py-1 sm:py-0">
                  <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest hidden sm:inline">From</span>
                  <input 
                    type="date" 
                    value={costingStartDate}
                    onChange={(e) => setCostingStartDate(e.target.value)}
                    className="text-[10px] font-black text-slate-700 outline-none bg-transparent cursor-pointer"
                    title="From Date for Materials Used"
                  />
                  <span className="text-slate-300 text-[10px] font-bold">to</span>
                  <input 
                    type="date" 
                    value={costingEndDate}
                    onChange={(e) => setCostingEndDate(e.target.value)}
                    className="text-[10px] font-black text-slate-700 outline-none bg-transparent cursor-pointer"
                    title="To Date for Materials Used"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleExportAllJobCosting}
                    disabled={isExporting}
                    title={`Export all materials used from ${costingStartDate} to ${costingEndDate}`}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-emerald-600 text-white px-4 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all disabled:opacity-50 active:scale-95 shadow-lg shadow-emerald-100"
                  >
                    {isExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <FileDown className="w-3 h-3" />}
                    Export All
                  </button>
                  <button
                    onClick={fetchSummary}
                    disabled={isSaving}
                    className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2.5 rounded-xl text-[9px] font-black uppercase tracking-widest hover:bg-blue-700 transition-all active:scale-95 shadow-lg shadow-blue-100"
                  >
                    {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <BarChart2 className="w-3 h-3" />}
                    Summary
                  </button>
                </div>
              </div>
            )}

           {viewMode === 'inventory' && (
             <div className="relative group">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 group-focus-within:text-blue-500 transition-colors" />
                <input 
                  type="text" 
                  placeholder="Search items..." 
                  className="pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-medium focus:ring-2 focus:ring-blue-500 outline-none w-64 shadow-sm"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
             </div>
           )}
           
           <div className="flex bg-slate-200 p-1 rounded-xl">
              <button 
                onClick={() => setViewMode('inventory')} 
                className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all ${viewMode === 'inventory' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
              >
                Master List
              </button>
              <button 
                onClick={() => setViewMode('costing')} 
                className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all ${viewMode === 'costing' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500 hover:text-slate-700'}`}
              >
                Job Cost Sheets
              </button>
           </div>

           {viewMode === 'inventory' && (
             <>
                <button 
                    onClick={handleExportMasterListPDF}
                    className="bg-white text-slate-600 border border-slate-200 p-2.5 rounded-xl hover:bg-slate-50 transition-all shadow-sm"
                    title="Export PDF"
                >
                    <Printer className="w-5 h-5" />
                </button>

                {!isReadOnly && (
                  <button 
                      onClick={handleSeedDatabase}
                      className="bg-white text-slate-600 border border-slate-200 p-2.5 rounded-xl hover:bg-slate-50 transition-all shadow-sm"
                      title="Import Default List"
                  >
                      <FileInput className="w-5 h-5" />
                  </button>
                )}

                {!isReadOnly && (
                  <button 
                      onClick={() => setShowAddModal(true)}
                      className="bg-slate-900 text-white p-2.5 rounded-xl hover:bg-slate-800 transition-all shadow-md flex items-center gap-2"
                  >
                      <Plus className="w-5 h-5" />
                  </button>
                )}
             </>
           )}
        </div>
      </div>

      {/* --- INVENTORY MASTER VIEW --- */}
      {viewMode === 'inventory' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 px-6 sm:hidden text-slate-400 animate-pulse">
            <ChevronRight className="w-4 h-4" />
            <span className="text-[10px] font-black uppercase tracking-widest">Scroll right to view more</span>
          </div>
          <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto relative custom-scrollbar">
              <table className="w-full text-left border-collapse min-w-[1000px]">
                <thead>
                <tr className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-widest border-b border-slate-200">
                    <th className="p-6 w-20 text-center">SR#</th>
                    <th className="p-6">Item Code</th>
                    <th className="p-6 w-[25%]">Description</th>
                    <th className="p-6 text-center">Unit</th>
                    <th className="p-6 text-center">Opening</th>
                    <th className="p-6 text-center">Purchased</th>
                    <th className="p-6 text-center">Consumed</th>
                    <th className="p-6 text-center">Stock</th>
                    <th className="p-6 text-center">Min. Level</th>
                    <th className="p-6 text-right">Price / Unit</th>
                    {!isReadOnly && <th className="p-6 text-center">Actions</th>}
                </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                {loading ? (
                    <tr>
                    <td colSpan={isReadOnly ? 7 : 8} className="p-12 text-center text-slate-400 font-medium">
                        <div className="flex justify-center items-center gap-2">
                        <Loader2 className="w-5 h-5 animate-spin" /> Loading inventory...
                        </div>
                    </td>
                    </tr>
                ) : filteredItems.length === 0 ? (
                    <tr>
                    <td colSpan={isReadOnly ? 7 : 8} className="p-12 text-center text-slate-400 font-medium italic">
                        No items found matching your search.
                        {!isReadOnly && (
                          <>
                            <br />
                            <button onClick={handleSeedDatabase} className="text-blue-600 hover:underline mt-2 text-xs font-bold uppercase tracking-widest">
                            Import Default Inventory
                            </button>
                          </>
                        )}
                    </td>
                    </tr>
                ) : (
                    filteredItems.map((item, index) => {
                    const isCritical = item.stock <= item.critical_stock;
                    const consumed = Math.max(0, (item.opening_stock + item.purchased_stock) - item.stock);
                    return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors group">
                        <td className="p-6 text-center font-bold text-slate-400">{index + 1}</td>
                        <td className="p-6 font-mono text-slate-600 font-medium">
                            {editingId === item.id ? (
                                <input 
                                    type="text"
                                    value={editCode}
                                    onChange={(e) => setEditCode(e.target.value)}
                                    className="w-full px-3 py-2 bg-white border border-blue-500 rounded-lg focus:outline-none font-mono text-slate-600"
                                />
                            ) : (
                                item.code || '-'
                            )}
                        </td>
                        <td className="p-6 font-bold text-slate-800">
                        {editingId === item.id ? (
                            <div className="space-y-3 min-w-[300px]">
                                <div className="flex items-center justify-between p-2 bg-slate-50 rounded-lg border border-slate-200">
                                    <div className="flex items-center gap-2">
                                        <Truck className={`w-4 h-4 ${editIsOutsource ? 'text-blue-600' : 'text-slate-400'}`} />
                                        <span className="text-[10px] font-bold uppercase text-slate-600">Outsource</span>
                                    </div>
                                    <button 
                                        type="button"
                                        onClick={() => setEditIsOutsource(!editIsOutsource)}
                                        className={`w-10 h-5 rounded-full transition-all relative ${editIsOutsource ? 'bg-blue-600' : 'bg-slate-200'}`}
                                    >
                                        <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-all ${editIsOutsource ? 'left-5.5' : 'left-0.5'}`} />
                                    </button>
                                </div>

                                <input 
                                    type="text"
                                    value={editDescription}
                                    onChange={(e) => setEditDescription(e.target.value)}
                                    className="w-full px-3 py-2 bg-white border border-blue-500 rounded-lg focus:outline-none font-bold text-slate-800"
                                    placeholder="Item Description"
                                />

                                {editIsOutsource && (
                                    <div className="grid grid-cols-2 gap-2 animate-in fade-in slide-in-from-top-1 duration-200">
                                        <div className="space-y-1">
                                            <label className="text-[8px] font-bold text-slate-400 uppercase tracking-widest ml-1">Vendor</label>
                                            <div className="relative">
                                                <select 
                                                    className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                                                    value={editVendorName} 
                                                    onChange={async (e) => {
                                                        if (e.target.value === 'ADD_NEW') {
                                                            const name = prompt("Enter new vendor name:");
                                                            if (name && name.trim()) {
                                                                const trimmed = name.trim();
                                                                if (!vendors.includes(trimmed)) {
                                                                    setVendors(prev => [...prev, trimmed]);
                                                                }
                                                                setEditVendorName(trimmed);
                                                                try {
                                                                    await supabase.from('vendors').upsert({ name: trimmed }, { onConflict: 'name' });
                                                                } catch (err) {
                                                                    console.error('Failed to save vendor:', err);
                                                                }
                                                            }
                                                        } else {
                                                            setEditVendorName(e.target.value);
                                                        }
                                                    }}
                                                >
                                                    <option value="">Select Vendor</option>
                                                    {vendors.map(v => <option key={v} value={v}>{v}</option>)}
                                                    <option value="ADD_NEW">+ Add New Vendor</option>
                                                </select>
                                                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                                            </div>
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[8px] font-bold text-slate-400 uppercase tracking-widest ml-1">Type</label>
                                            <div className="relative">
                                                <select 
                                                    className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                                                    value={editOutsourceType} 
                                                    onChange={e => setEditOutsourceType(e.target.value)}
                                                >
                                                    <option value="">Select Type</option>
                                                    {outsourceTypes.map(t => <option key={t} value={t}>{t}</option>)}
                                                </select>
                                                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                                            </div>
                                        </div>
                                        <div className="space-y-1">
                                            <label className="text-[8px] font-bold text-slate-400 uppercase tracking-widest ml-1">Location</label>
                                            <div className="relative">
                                                <select 
                                                    className="w-full px-2 py-1.5 bg-white border border-slate-200 rounded-lg text-[10px] font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                                                    value={editLocation} 
                                                    onChange={e => setEditLocation(e.target.value)}
                                                >
                                                    <option value="">Select Location</option>
                                                    {locations.map(l => <option key={l} value={l}>{l}</option>)}
                                                </select>
                                                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                                            </div>
                                        </div>
                                        {editOutsourceType.startsWith('Truck') && (
                                            <div className="space-y-1">
                                                <label className="text-[8px] font-bold text-slate-400 uppercase tracking-widest ml-1">Schedule</label>
                                                <div className="flex gap-1">
                                                    {['Per trip', 'Full Day'].map(s => (
                                                        <button
                                                            key={s}
                                                            type="button"
                                                            onClick={() => setEditTruckSchedule(s)}
                                                            className={`flex-1 py-1 rounded-md text-[8px] font-bold uppercase tracking-wider transition-all border ${editTruckSchedule === s ? 'bg-blue-50 border-blue-200 text-blue-600' : 'bg-white border-slate-200 text-slate-400'}`}
                                                        >
                                                            {s === 'Per trip' ? 'Trip' : 'Day'}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-2">
                                    {item.is_outsource && (
                                        <span className="px-2 py-0.5 bg-blue-100 text-blue-600 rounded-md text-[8px] font-bold uppercase tracking-widest border border-blue-200">
                                            Outsource
                                        </span>
                                    )}
                                    <span className="font-bold text-slate-800">{item.description}</span>
                                </div>
                                {item.is_outsource && (
                                    <div className="flex items-center gap-3 text-[10px] text-slate-400 font-medium uppercase tracking-wider">
                                        <span className="flex items-center gap-1"><User className="w-3 h-3" /> {item.vendor_name}</span>
                                        <span className="flex items-center gap-1"><Truck className="w-3 h-3" /> {item.outsource_type}</span>
                                        {item.location && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {item.location}</span>}
                                    </div>
                                )}
                            </div>
                        )}
                        </td>
                        <td className="p-6 text-center">
                            <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-lg text-[10px] font-bold uppercase tracking-wide border border-slate-200">
                                {item.unit}
                            </span>
                        </td>
                        <td className="p-6 text-center">
                        {editingId === item.id ? (
                            <input 
                                type="number" 
                                min="0"
                                value={editOpeningStock}
                                onChange={(e) => setEditOpeningStock(e.target.value)}
                                className="w-20 px-2 py-2 text-center bg-white border border-blue-500 rounded-lg focus:outline-none font-bold text-slate-800"
                            />
                        ) : (
                            <span className="font-bold text-slate-700">{item.opening_stock}</span>
                        )}
                        </td>
                        <td className="p-6 text-center relative">
                            <div className="flex flex-col items-center gap-1">
                                <span className="font-bold text-blue-600">{item.purchased_stock}</span>
                                {!isReadOnly && (
                                    <button 
                                        onClick={() => {
                                            setSelectedItemForPurchase(item);
                                            setShowPurchaseModal(true);
                                        }}
                                        className="text-[9px] font-bold text-blue-500 hover:text-blue-700 underline uppercase tracking-tighter"
                                    >
                                        Add Purchase
                                    </button>
                                )}
                                {purchases[item.id] && (
                                    <button 
                                        onClick={() => setShowPurchaseHistory(showPurchaseHistory === item.id ? null : item.id)}
                                        className="text-[9px] font-bold text-slate-400 hover:text-slate-600 uppercase tracking-tighter"
                                    >
                                        {showPurchaseHistory === item.id ? 'Hide History' : 'View History'}
                                    </button>
                                )}
                            </div>
                            {showPurchaseHistory === item.id && purchases[item.id] && (
                                <div className="absolute z-50 mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3.5 text-left animate-in fade-in zoom-in-95 duration-200">
                                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-2">
                                        <h4 className="text-[10px] font-black text-slate-500 uppercase tracking-wider">Purchase History</h4>
                                        <span className="text-[9px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">{purchases[item.id].length} records</span>
                                    </div>
                                    <div className="max-h-48 overflow-y-auto space-y-2 custom-scrollbar pr-1">
                                        {purchases[item.id].map((p: any) => (
                                            <div key={p.id} className="flex items-center justify-between text-[11px] p-2 rounded-xl bg-slate-50 border border-slate-100/80">
                                                <div className="flex flex-col">
                                                    <span className="font-semibold text-slate-700 text-[10px]">{p.purchase_date}</span>
                                                    <span className="font-black text-blue-600">+{p.quantity} {item.unit || 'units'}</span>
                                                </div>
                                                {canReversePurchase && (
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setReversePurchaseTarget({ purchase: p, item });
                                                        }}
                                                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center gap-1 transition-all shadow-2xs border border-rose-200/60 cursor-pointer"
                                                        title="Reverse / Undo this purchase (Admin Only)"
                                                    >
                                                        <RotateCcw className="w-2.5 h-2.5 text-rose-600" />
                                                        <span>Reverse</span>
                                                    </button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </td>
                        <td className="p-6 text-center">
                            <span className="font-bold text-orange-600">{consumed}</span>
                        </td>
                        <td className="p-6 text-center">
                            <div className={`font-bold inline-flex items-center gap-1.5 px-3 py-1 rounded-lg ${isCritical ? 'text-rose-600 bg-rose-50 border border-rose-100' : 'text-slate-700 bg-slate-50'}`}>
                                {isCritical ? <AlertTriangle className="w-3 h-3" /> : <Package className="w-3 h-3" />}
                                {item.stock}
                            </div>
                        </td>
                        <td className="p-6 text-center">
                        {editingId === item.id ? (
                            <input 
                                type="number" 
                                min="0"
                                value={editCriticalStock}
                                onChange={(e) => setEditCriticalStock(e.target.value)}
                                className="w-20 px-2 py-2 text-center bg-white border border-blue-500 rounded-lg focus:outline-none font-bold text-slate-800"
                            />
                        ) : (
                            <span className="text-xs font-bold text-slate-400">{item.critical_stock}</span>
                        )}
                        </td>
                        <td className="p-6 text-right">
                        {editingId === item.id ? (
                            <input 
                            type="number" 
                            value={editPrice}
                            onChange={(e) => setEditPrice(e.target.value)}
                            className="w-24 px-2 py-2 text-right bg-white border border-blue-500 rounded-lg focus:outline-none font-bold text-slate-800"
                            />
                        ) : (
                            <div className="flex flex-col items-end gap-1">
                               <span className="font-bold text-slate-700">AED {item.price.toFixed(2)}</span>
                               {!isReadOnly && (
                                   <button 
                                       onClick={() => {
                                           setShowPriceModal(item.id);
                                           setNewPrice(item.price);
                                       }}
                                       className="text-[9px] font-bold text-blue-500 hover:text-blue-700 underline uppercase tracking-tighter"
                                   >
                                       Update Rate
                                   </button>
                               )}
                            </div>
                        )}
                        </td>
                        {!isReadOnly && (
                          <td className="p-6 text-center">
                          {editingId === item.id ? (
                              <div className="flex items-center justify-center gap-2">
                              <button onClick={() => saveEdit(item.id)} className="p-2 bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 transition-colors">
                                  <Save className="w-4 h-4" />
                              </button>
                              <button onClick={cancelEdit} className="p-2 bg-rose-50 text-rose-600 rounded-lg hover:bg-rose-100 transition-colors">
                                  <X className="w-4 h-4" />
                              </button>
                              </div>
                          ) : (
                              <div className="flex items-center justify-center gap-2 transition-all">
                                <button onClick={() => startEditing(item)} className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors">
                                  <Edit2 className="w-4 h-4" />
                                </button>
                                <button onClick={() => handleDeleteItem(item.id)} className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                          )}
                          </td>
                        )}
                    </tr>
                    );
                }))}
                </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* --- JOB COSTING VIEW --- */}
      {viewMode === 'costing' && (
        <div className="space-y-6">
            <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm relative z-50">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block ml-1">Select Active Job or Warehouse Activity</label>
                    <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 self-start sm:self-auto">
                        <button
                            type="button"
                            onClick={() => setJobFilterCategory('all')}
                            className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${jobFilterCategory === 'all' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        >
                            All ({jobs.filter(j => !j.is_transporter).length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setJobFilterCategory('schedule')}
                            className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${jobFilterCategory === 'schedule' ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        >
                            Schedule ({jobs.filter(j => !j.is_transporter && !j.is_warehouse_activity).length})
                        </button>
                        <button
                            type="button"
                            onClick={() => setJobFilterCategory('warehouse')}
                            className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all ${jobFilterCategory === 'warehouse' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'}`}
                        >
                            Warehouse ({jobs.filter(j => j.is_warehouse_activity).length})
                        </button>
                    </div>
                </div>
                <div className="flex flex-col lg:flex-row gap-4">
                    <div className="flex-1 relative" ref={dropdownRef}>
                        <div className="relative">
                            <input 
                                type="text"
                                className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-black outline-none focus:ring-2 focus:ring-blue-500 transition-all shadow-sm"
                                placeholder="Search Job No., Shipper, or Warehouse Activity..."
                                value={jobSearchTerm}
                                onChange={(e) => {
                                    setJobSearchTerm(e.target.value);
                                    setShowJobSuggestions(true);
                                    if (e.target.value === '') setSelectedJobId('');
                                }}
                                onFocus={() => setShowJobSuggestions(true)}
                            />
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                                <ChevronDown className="w-4 h-4" />
                            </div>
                        </div>
                        {showJobSuggestions && (
                            <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl z-50 max-h-64 overflow-y-auto custom-scrollbar animate-in fade-in slide-in-from-top-2">
                                {filteredJobs.length > 0 ? (
                                    filteredJobs.map(job => (
                                        <div 
                                            key={job.id} 
                                            onClick={() => selectJob(job)}
                                            className="px-5 py-4 hover:bg-slate-50 cursor-pointer border-b border-slate-50 last:border-none group/item"
                                        >
                                            <div className="flex justify-between items-center gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="text-sm font-black text-slate-900 group-hover/item:text-blue-600 transition-colors uppercase tracking-tight truncate">
                                                        {job.shipper_name || job.activity_name || 'Warehouse Activity'}
                                                    </span>
                                                    {job.is_warehouse_activity && (
                                                        <span className="px-2 py-0.5 bg-amber-100 text-amber-800 text-[8px] font-black uppercase rounded border border-amber-200 shrink-0">
                                                            Warehouse Area
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-[9px] font-black text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-100 shrink-0">{job.id}</span>
                                            </div>
                                            {job.activity_name && job.shipper_name && (
                                                <div className="text-[10px] font-bold text-amber-700 mt-1">
                                                    Activity: {job.activity_name}
                                                </div>
                                            )}
                                            <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold mt-1 group-hover/item:text-slate-500 transition-colors">
                                                <MapPin className="w-3 h-3" />
                                                <span className="truncate">{job.location || 'Warehouse Dock / Local'}</span>
                                            </div>
                                        </div>
                                    ))
                                ) : (
                                    <div className="px-5 py-6 text-center">
                                        <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest italic">No matching records found</p>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {selectedJobId && (
                        <div className="grid grid-cols-2 sm:flex sm:flex-row gap-2">
                            {(() => {
                                const job = jobs.find(j => j.id === selectedJobId);
                                const isWarehouse = job?.is_warehouse_activity;
                                const reqUser = users.find(u => u.employee_id === job?.requester_id);
                                return (
                                    <>
                                        <div className="flex flex-col justify-center px-4 py-2.5 bg-slate-50 rounded-2xl border border-slate-100 min-w-0 sm:min-w-[130px]">
                                            <span className="text-[8px] text-slate-400 font-black uppercase tracking-wider mb-0.5">Requester</span>
                                            <span className="text-xs font-black text-slate-800 truncate">
                                                {reqUser ? reqUser.name : (job?.requester_id || 'N/A')}
                                            </span>
                                        </div>
                                        <div className={`flex flex-col justify-center px-4 py-2.5 rounded-2xl border min-w-0 sm:min-w-[140px] ${isWarehouse ? 'bg-amber-50/70 border-amber-200' : 'bg-blue-50/50 border-blue-100/50'}`}>
                                            <span className={`text-[8px] font-black uppercase tracking-wider mb-0.5 ${isWarehouse ? 'text-amber-700' : 'text-blue-600/60'}`}>
                                                {isWarehouse ? 'Warehouse Area Activity' : 'Shipper'}
                                            </span>
                                            <span className={`text-xs font-black truncate ${isWarehouse ? 'text-amber-950' : 'text-blue-900'}`}>
                                                {job?.shipper_name || 'N/A'}
                                            </span>
                                        </div>
                                        {job?.activity_name && (
                                            <div className="flex flex-col justify-center px-4 py-2.5 bg-amber-50/30 rounded-2xl border border-amber-100 min-w-0 sm:min-w-[130px]">
                                                <span className="text-[8px] text-amber-700 font-black uppercase tracking-wider mb-0.5">Activity</span>
                                                <span className="text-xs font-black text-amber-900 truncate">{job.activity_name}</span>
                                            </div>
                                        )}
                                        <div className="flex flex-col justify-center px-4 py-2.5 bg-slate-50 rounded-2xl border border-slate-100 min-w-0 sm:min-w-[120px]">
                                            <span className="text-[8px] text-slate-400 font-black uppercase tracking-wider mb-0.5">Location</span>
                                            <span className="text-xs font-black text-slate-800 truncate" title={job?.location}>
                                                {job?.location || 'Warehouse Dock'}
                                            </span>
                                        </div>
                                        <div className="flex flex-col justify-center px-4 py-2.5 bg-slate-50 rounded-2xl border border-slate-100 min-w-0 sm:min-w-[90px]">
                                            <span className="text-[8px] text-slate-400 font-black uppercase tracking-wider mb-0.5">Volume</span>
                                            <span className="text-xs font-black text-slate-800">{job?.volume_cbm || 0} <span className="text-[10px]">m³</span></span>
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    )}
                </div>
            </div>

            {/* Render Cost Sheet Form only when available */}
            {selectedJobId ? (
                sheetLoading ? (
                    <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm p-20 flex flex-col items-center justify-center">
                        <Loader2 className="w-12 h-12 text-blue-500 animate-spin mb-4" />
                        <p className="text-slate-500 font-bold text-sm">Retrieving Cost Sheet...</p>
                    </div>
                ) : currentSheet ? (
                    <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm overflow-hidden flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-500">
                        {/* Cost Sheet Set Selector Bar */}
                        <div className="bg-slate-900 text-white p-4 sm:p-5 px-6 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div className="flex items-center gap-3 flex-wrap">
                                <div className="flex items-center gap-2">
                                    <FileText className="w-4 h-4 text-blue-400" />
                                    <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                        Cost Sheet Sets for {selectedJobId.split('#')[0]}:
                                    </span>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    {allJobSheets.length > 0 ? (
                                        allJobSheets.map((s, idx) => {
                                            const label = idx === 0 ? `Set 1 (Main)` : `Set ${idx + 1}`;
                                            const isActive = currentSheet?.job_id === s.job_id;
                                            return (
                                                <button
                                                    key={s.job_id}
                                                    type="button"
                                                    onClick={() => fetchCostSheet(selectedJobId, s.job_id)}
                                                    className={`px-3.5 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-2 border ${isActive ? 'bg-blue-600 border-blue-500 text-white shadow-lg shadow-blue-500/30 ring-2 ring-blue-400/30' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}`}
                                                >
                                                    <span>{label}</span>
                                                    <span className={`text-[8px] px-2 py-0.5 rounded-full font-black uppercase ${s.status === 'Finalized' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'}`}>
                                                        {s.status}
                                                    </span>
                                                </button>
                                            );
                                        })
                                    ) : (
                                        <span className="text-xs font-black text-slate-200 bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-xl">Set 1 (Main)</span>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={handleCreateNewSheet}
                                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-emerald-600/20 shrink-0 self-start sm:self-auto cursor-pointer"
                                title="Create another set of cost sheet for this same job number"
                            >
                                <Plus className="w-4 h-4" />
                                + Create Additional Cost Sheet
                            </button>
                        </div>

                        {/* Stage Navigation */}
                        <div className="flex border-b border-slate-200">
                            {!onlyFinalAssessment && (
                                <>
                                    <button 
                                        onClick={() => setCostingStage('Issued')} 
                                        className={`flex-1 py-4 text-center text-xs font-bold uppercase tracking-widest transition-all ${costingStage === 'Issued' ? 'bg-white text-blue-600 border-b-2 border-blue-600' : 'bg-slate-50 text-slate-400 hover:text-slate-600'}`}
                                    >
                                        1. Issued Form
                                    </button>
                                    <button 
                                        onClick={() => setCostingStage('Returned')} 
                                        className={`flex-1 py-4 text-center text-xs font-bold uppercase tracking-widest transition-all ${costingStage === 'Returned' ? 'bg-white text-blue-600 border-b-2 border-blue-600' : 'bg-slate-50 text-slate-400 hover:text-slate-600'}`}
                                    >
                                        2. Returned Form
                                    </button>
                                </>
                            )}
                            <button 
                                onClick={() => setCostingStage('Final')} 
                                className={`flex-1 py-4 text-center text-xs font-bold uppercase tracking-widest transition-all ${costingStage === 'Final' ? 'bg-white text-emerald-600 border-b-2 border-emerald-600' : 'bg-slate-50 text-slate-400 hover:text-slate-600'}`}
                            >
                                {onlyFinalAssessment ? 'Final Assessment' : '3. Final Assessment'}
                            </button>
                        </div>

                        <div className="p-6 md:p-8">
                            {costingStage !== 'Final' && (
                                <div className="flex gap-4 mb-6 items-center">
                                    <div className="flex-1 relative">
                                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                        <input 
                                            type="text" 
                                            placeholder="Filter material list..."
                                            className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none"
                                            value={searchMaterial}
                                            onChange={e => setSearchMaterial(e.target.value)}
                                        />
                                    </div>
                                </div>
                            )}

                            <div className="flex items-center gap-2 mb-2 sm:hidden text-slate-400 animate-pulse">
                                <ChevronRight className="w-4 h-4" />
                                <span className="text-[10px] font-black uppercase tracking-widest">Scroll right to view more</span>
                            </div>
                            <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-[600px] overflow-y-auto custom-scrollbar">
                                <table className="w-full text-left min-w-[700px]">
                                    <thead>
                                        <tr className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase tracking-widest sticky top-0 z-10 border-b border-slate-200">
                                            <th className="p-4 bg-slate-50">Material Description</th>
                                            <th className="p-4 text-center w-24 bg-slate-50">Unit</th>
                                            <th className="p-4 text-center w-32 bg-blue-50/50 text-blue-700">Issued Qty</th>
                                            <th className="p-4 text-center w-32 bg-orange-50/50 text-orange-700">Returned Qty</th>
                                            <th className="p-4 text-center w-24 bg-slate-100 text-slate-700">Consumed</th>
                                            {costingStage === 'Final' && <th className="p-4 text-right w-32 bg-emerald-50/50 text-emerald-700">Cost (AED)</th>}
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                        {visibleSheetItems.map((item) => {
                                            const consumed = Math.max(0, item.issued_qty - item.returned_qty);
                                            const cost = consumed * item.price;
                                            
                                            // Only hide items in Final stage if no activity
                                            if (costingStage === 'Final' && item.issued_qty === 0 && item.returned_qty === 0) return null;

                                            return (
                                                <tr key={item.inventory_id} className="hover:bg-slate-50/50 transition-colors">
                                                    <td className="p-4 text-sm font-bold text-slate-700">
                                                        <div className="flex items-center gap-2">
                                                            {item.description}
                                                            {item.is_outsource && (
                                                                <span className="px-1.5 py-0.5 bg-blue-50 text-blue-600 text-[8px] font-black uppercase rounded border border-blue-100 shrink-0">Outsource</span>
                                                            )}
                                                        </div>
                                                        <div className="text-[9px] text-slate-400 font-normal">{item.code}</div>
                                                    </td>
                                                    <td className="p-4 text-center text-xs font-bold text-slate-500">{item.unit}</td>
                                                    <td className="p-4 text-center bg-blue-50/10">
                                                        <input 
                                                            type="number" 
                                                            min="0"
                                                            disabled={costingStage !== 'Issued'}
                                                            className={`w-full text-center p-2 rounded-lg text-sm font-bold outline-none ${costingStage === 'Issued' ? 'bg-white border border-blue-200 focus:ring-1 focus:ring-blue-500 text-slate-900 shadow-sm' : 'bg-transparent text-slate-600'}`}
                                                            value={item.issued_qty || ''}
                                                            placeholder="0"
                                                            onChange={e => updateSheetItem(item.inventory_id, 'issued_qty', parseInt(e.target.value) || 0)}
                                                        />
                                                    </td>
                                                    <td className="p-4 text-center bg-orange-50/10">
                                                        <input 
                                                            type="number" 
                                                            min="0"
                                                            disabled={costingStage !== 'Returned'}
                                                            className={`w-full text-center p-2 rounded-lg text-sm font-bold outline-none ${costingStage === 'Returned' ? 'bg-white border border-orange-200 focus:ring-1 focus:ring-orange-500 text-slate-900 shadow-sm' : 'bg-transparent text-slate-600'}`}
                                                            value={item.returned_qty || ''}
                                                            placeholder="0"
                                                            onChange={e => updateSheetItem(item.inventory_id, 'returned_qty', parseInt(e.target.value) || 0)}
                                                        />
                                                    </td>
                                                    <td className="p-4 text-center bg-slate-50 font-bold text-slate-800 text-sm border-l border-slate-100">
                                                        {consumed}
                                                    </td>
                                                    {costingStage === 'Final' && (
                                                        <td className="p-4 text-right font-bold text-emerald-600 text-sm bg-emerald-50/20">
                                                            {cost.toFixed(2)}
                                                        </td>
                                                    )}
                                                </tr>
                                            )
                                        })}
                                        {visibleSheetItems.length === 0 && (
                                            <tr>
                                                <td colSpan={6} className="p-8 text-center text-slate-400 text-sm italic">
                                                    No materials found matching filter.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>

                            {/* Manual Cost Items Section - Only in Final Assessment */}
                            {costingStage === 'Final' && (
                                <div className="mt-8 space-y-4 animate-in fade-in duration-500">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <Calculator className="w-5 h-5 text-blue-600" />
                                            <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest">Manual Cost Items</h3>
                                            <span className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[10px] font-black uppercase rounded border border-blue-100">Special Costs</span>
                                        </div>
                                        {!isReadOnly && (
                                            <button 
                                                onClick={() => {
                                                    const updatedManual = [...(currentSheet.manual_items || []), { id: crypto.randomUUID(), description: '', cost: 0 }];
                                                    setCurrentSheet({ ...currentSheet, manual_items: updatedManual });
                                                }}
                                                className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-blue-700 transition-all shadow-md shadow-blue-100 active:scale-95"
                                            >
                                                <Plus className="w-3.5 h-3.5" /> Add Manual Item
                                            </button>
                                        )}
                                    </div>
                                    
                                    <div className="overflow-hidden bg-slate-50/50 rounded-[1.5rem] border border-slate-200">
                                        <table className="w-full text-left">
                                            <thead>
                                                <tr className="bg-slate-100/50 text-slate-500 text-[9px] font-bold uppercase tracking-widest border-b border-slate-200">
                                                    <th className="p-4">Description (e.g. Food cost, Extra Labor)</th>
                                                    <th className="p-4 w-48 text-right">Cost (AED)</th>
                                                    {!isReadOnly && <th className="p-4 w-16 text-center"></th>}
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-slate-200">
                                                {(currentSheet.manual_items || []).length === 0 ? (
                                                    <tr>
                                                        <td colSpan={isReadOnly ? 2 : 3} className="p-8 text-center text-slate-400 text-xs font-bold uppercase tracking-widest italic bg-white/50">
                                                            No manual costs added yet.
                                                        </td>
                                                    </tr>
                                                ) : (
                                                    (currentSheet.manual_items || []).map((mItem, idx) => (
                                                        <tr key={mItem.id} className="bg-white/40 hover:bg-white/80 transition-colors">
                                                            <td className="p-3">
                                                                <input 
                                                                    disabled={isReadOnly}
                                                                    type="text" 
                                                                    placeholder="Enter description (e.g. Food cost)"
                                                                    className="w-full bg-transparent border-b border-transparent focus:border-blue-400 outline-none p-1 text-sm font-bold text-slate-700 placeholder:text-slate-300 placeholder:font-normal"
                                                                    value={mItem.description}
                                                                    onChange={e => {
                                                                        const updatedManual = [...(currentSheet.manual_items || [])];
                                                                        updatedManual[idx].description = e.target.value;
                                                                        setCurrentSheet({ ...currentSheet, manual_items: updatedManual });
                                                                    }}
                                                                />
                                                            </td>
                                                            <td className="p-3">
                                                                <div className="flex items-center justify-end gap-2">
                                                                    <span className="text-[10px] font-bold text-slate-400">AED</span>
                                                                    <input 
                                                                        disabled={isReadOnly}
                                                                        type="number" 
                                                                        placeholder="0.00"
                                                                        className="w-32 bg-transparent text-right border-b border-transparent focus:border-blue-400 outline-none p-1 text-sm font-black text-blue-600 placeholder:text-blue-200"
                                                                        value={mItem.cost || ''}
                                                                        onChange={e => {
                                                                            const updatedManual = [...(currentSheet.manual_items || [])];
                                                                            updatedManual[idx].cost = parseFloat(e.target.value) || 0;
                                                                            setCurrentSheet({ ...currentSheet, manual_items: updatedManual });
                                                                        }}
                                                                    />
                                                                </div>
                                                            </td>
                                                            {!isReadOnly && (
                                                                <td className="p-3 text-center">
                                                                    <button 
                                                                        onClick={() => {
                                                                            const updatedManual = (currentSheet.manual_items || []).filter((_, i) => i !== idx);
                                                                            setCurrentSheet({ ...currentSheet, manual_items: updatedManual });
                                                                        }}
                                                                        className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all"
                                                                    >
                                                                        <Trash2 className="w-4 h-4" />
                                                                    </button>
                                                                </td>
                                                            )}
                                                        </tr>
                                                    ))
                                                )}
                                            </tbody>
                                            <tfoot>
                                                <tr className="bg-slate-900 text-white">
                                                    <td className="p-4 text-right text-xs font-bold uppercase tracking-widest">Grand Total Cost</td>
                                                    <td className="p-4 text-right text-lg font-black" colSpan={isReadOnly ? 1 : 2}>
                                                        {calculateTotalCost().toFixed(2)} AED
                                                    </td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                </div>
                            )}

                            {costingStage === 'Final' && (
                                <div className="mt-8">
                                    {/* Keep existing total summary row if desired, but we integrated it above for manual section */}
                                </div>
                            )}

                            <div className="mt-8 flex flex-col md:flex-row items-center justify-between gap-4">
                                {costingStage === 'Final' && currentSheet && (
                                    <div className="flex flex-wrap items-center gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200 w-full md:w-auto">
                                        <div className="flex items-center gap-3">
                                            <label className="text-[10px] font-bold uppercase tracking-widest text-slate-500 whitespace-nowrap">Date of Packing:</label>
                                            <input 
                                                type="date" 
                                                className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-1 focus:ring-blue-500"
                                                value={currentSheet.packing_date || ''}
                                                onChange={e => setCurrentSheet({...currentSheet, packing_date: e.target.value})}
                                            />
                                        </div>
                                        <div className="flex items-center gap-3 border-l border-slate-200 pl-3">
                                            <label className="text-[10px] font-bold uppercase tracking-widest text-slate-500 whitespace-nowrap">CBM:</label>
                                            <input 
                                                type="number"
                                                step="0.01"
                                                placeholder="0.00"
                                                className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-1 focus:ring-blue-500 w-24"
                                                value={currentSheet.cbm || ''}
                                                onChange={e => setCurrentSheet({...currentSheet, cbm: parseFloat(e.target.value) || 0})}
                                            />
                                        </div>
                                        <div className="flex items-center gap-3 border-l border-slate-200 pl-3">
                                            <label className="text-[10px] font-bold uppercase tracking-widest text-slate-500 whitespace-nowrap">Category:</label>
                                            <select 
                                                className="bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm font-bold outline-none focus:ring-1 focus:ring-blue-500"
                                                value={currentSheet.job_category || ''}
                                                onChange={e => setCurrentSheet({...currentSheet, job_category: e.target.value as any})}
                                            >
                                                <option value="">Select Category</option>
                                                <option value="Import">Import</option>
                                                <option value="Export">Export</option>
                                                <option value="Storage">Storage</option>
                                                <option value="Domestic">Domestic</option>
                                            </select>
                                        </div>
                                    </div>
                                )}
                                <div className="flex flex-wrap justify-end gap-3 w-full lg:w-auto">
                                    {costingStage === 'Final' && (
                                        <>
                                            <button
                                                onClick={handleExportJobExcel}
                                                className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-emerald-600 text-white px-5 py-2.5 rounded-xl font-black uppercase text-[10px] tracking-widest hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100 active:scale-95"
                                            >
                                                <FileDown className="w-4 h-4" /> Export
                                            </button>
                                            <button
                                                onClick={handleExportPDF}
                                                className="flex-1 sm:flex-none flex items-center justify-center gap-2 bg-slate-900 text-white px-5 py-2.5 rounded-xl font-black uppercase text-[10px] tracking-widest hover:bg-slate-800 transition-all shadow-xl shadow-slate-900/20 active:scale-95"
                                            >
                                                <Printer className="w-4 h-4" /> Save PDF
                                            </button>
                                        </>
                                    )}
                                    {costingStage === 'Final' && currentSheet?.status === 'Finalized' && !onlyFinalAssessment && (
                                        <button
                                            onClick={handleRedeductStock}
                                            disabled={isSaving}
                                            className="flex items-center gap-2 bg-white text-slate-600 border border-slate-200 px-6 py-3 rounded-xl font-bold uppercase text-[11px] tracking-widest hover:bg-slate-50 transition-all shadow-sm"
                                        >
                                            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                                            Re-Deduct Stock
                                        </button>
                                    )}
                                    
                                    {((costingStage === 'Issued' && !onlyFinalAssessment) || (costingStage === 'Final' && !isReadOnly)) && currentSheet && (
                                        <button
                                            onClick={() => setShowDeleteSheetConfirm(true)}
                                            disabled={isSaving}
                                            className="flex items-center gap-2 bg-rose-50 text-rose-600 border border-rose-100 px-6 py-3 rounded-xl font-bold uppercase text-[11px] tracking-widest hover:bg-rose-100 transition-all shadow-sm"
                                        >
                                            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                                            Delete Form
                                        </button>
                                    )}

                                    {!onlyFinalAssessment && (
                                        <button 
                                            onClick={saveCostSheet}
                                            disabled={isSaving}
                                            className="flex items-center gap-2 bg-blue-600 text-white px-8 py-3 rounded-xl font-bold uppercase text-[11px] tracking-widest hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                                            {isSaving ? 'Processing Update...' : `Save & Update Stock`}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                ) : null
            ) : (
                <div className="bg-white rounded-[2rem] border-2 border-dashed border-slate-200 p-20 flex flex-col items-center justify-center text-center">
                    <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mb-4">
                        <FileText className="w-8 h-8 text-slate-300" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-800">No Job Selected</h3>
                    <p className="text-slate-400 text-sm mt-1 max-w-md">Search and select an active job above to view or create its cost sheet.</p>
                </div>
            )}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-sm shadow-2xl p-8 animate-in zoom-in-95 duration-200">
            <div className="flex flex-col items-center text-center gap-4">
              <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center text-rose-600">
                <Trash2 className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-slate-800 uppercase tracking-widest">Confirm Delete</h3>
                <p className="text-sm text-slate-400 font-medium mt-1">Are you sure you want to remove this item from the master list? This cannot be undone and will be removed from the database.</p>
              </div>
              <div className="flex w-full gap-3 mt-4">
                <button 
                  onClick={() => setItemToDelete(null)}
                  className="flex-1 py-3 bg-slate-100 text-slate-600 rounded-xl text-xs font-bold uppercase tracking-widest hover:bg-slate-200 transition-all"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => confirmDelete(itemToDelete)}
                  className="flex-1 py-3 bg-rose-600 text-white rounded-xl text-xs font-bold uppercase tracking-widest hover:bg-rose-700 transition-all shadow-lg shadow-rose-200"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
            <div className="p-8 border-b bg-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold text-slate-800 uppercase tracking-widest">New Inventory Item</h3>
                <p className="text-sm text-slate-400 font-medium">Add to master list</p>
              </div>
              <button onClick={() => setShowAddModal(false)} className="p-2 hover:bg-slate-50 rounded-xl transition-all text-slate-400"><X className="w-6 h-6" /></button>
            </div>
            
            <form onSubmit={handleAddItem} className="p-8 space-y-6">
              {/* Outsource Toggle */}
              <div className="flex items-center justify-between p-4 bg-slate-50 rounded-2xl border border-slate-200">
                <div className="flex items-center gap-3">
                  <Truck className={`w-5 h-5 ${newItem.is_outsource ? 'text-blue-600' : 'text-slate-400'}`} />
                  <div>
                    <p className="text-sm font-bold text-slate-800">Outsource Item</p>
                    <p className="text-[10px] text-slate-400 font-medium uppercase tracking-wider">Toggle for external services</p>
                  </div>
                </div>
                <button 
                  type="button"
                  onClick={() => setNewItem({...newItem, is_outsource: !newItem.is_outsource})}
                  className={`w-12 h-6 rounded-full transition-all relative ${newItem.is_outsource ? 'bg-blue-600' : 'bg-slate-200'}`}
                >
                  <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${newItem.is_outsource ? 'left-7' : 'left-1'}`} />
                </button>
              </div>

              {newItem.is_outsource ? (
                <div className="space-y-6 animate-in fade-in slide-in-from-top-2 duration-300">
                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Item Code</label>
                      <input 
                          type="text" 
                          className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                          value={newItem.code} 
                          onChange={e => setNewItem({...newItem, code: e.target.value})} 
                          placeholder="OUT-..." 
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Vendor Name</label>
                      <div className="relative">
                        <select 
                            className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                            value={newItem.vendor_name} 
                            onChange={e => {
                              if (e.target.value === 'ADD_NEW') {
                                setShowAddVendorInput(true);
                              } else {
                                setNewItem({...newItem, vendor_name: e.target.value});
                              }
                            }}
                        >
                            <option value="">Select Vendor</option>
                            {vendors.map(v => <option key={v} value={v}>{v}</option>)}
                            <option value="ADD_NEW">+ Add New Vendor</option>
                        </select>
                        <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                      </div>
                    </div>
                  </div>

                  {showAddVendorInput && (
                    <div className="flex gap-2 animate-in zoom-in-95 duration-200">
                      <input 
                        type="text"
                        className="flex-1 px-4 py-2 bg-white border border-blue-200 rounded-lg text-sm font-medium focus:ring-1 focus:ring-blue-500 outline-none"
                        placeholder="New Vendor Name"
                        value={newVendorName}
                        onChange={e => setNewVendorName(e.target.value)}
                      />
                      <button 
                        type="button"
                        onClick={async () => {
                          const trimmed = newVendorName.trim();
                          if (trimmed) {
                            if (!vendors.includes(trimmed)) {
                              setVendors(prev => [...prev, trimmed]);
                            }
                            setNewItem(prev => ({ ...prev, vendor_name: trimmed }));
                            setNewVendorName('');
                            setShowAddVendorInput(false);
                            
                            try {
                              await supabase.from('vendors').upsert({ name: trimmed }, { onConflict: 'name' });
                            } catch (err) {
                              console.error('Failed to save vendor to database:', err);
                            }
                          }
                        }}
                        className="px-4 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-blue-700 transition-all"
                      >
                        Add
                      </button>
                      <button 
                        type="button"
                        onClick={() => setShowAddVendorInput(false)}
                        className="px-4 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs font-bold uppercase tracking-widest hover:bg-slate-200 transition-all"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Type of Outsource</label>
                      <div className="relative">
                        <select 
                            className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                            value={newItem.outsource_type} 
                            onChange={e => {
                                const val = e.target.value;
                                const desc = `${val}${newItem.location ? ` - ${newItem.location}` : ''}${newItem.vendor_name ? ` (${newItem.vendor_name})` : ''}`;
                                setNewItem({...newItem, outsource_type: val, description: desc});
                            }}
                        >
                            <option value="">Select Type</option>
                            {outsourceTypes.map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                        <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Location</label>
                      <div className="relative">
                        <select 
                            className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none appearance-none" 
                            value={newItem.location} 
                            onChange={e => {
                                const val = e.target.value;
                                const desc = `${newItem.outsource_type}${val ? ` - ${val}` : ''}${newItem.vendor_name ? ` (${newItem.vendor_name})` : ''}`;
                                setNewItem({...newItem, location: val, description: desc});
                            }}
                        >
                            <option value="">Select Location</option>
                            {locations.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>
                        <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                      </div>
                    </div>
                  </div>

                  {newItem.outsource_type.startsWith('Truck') && (
                    <div className="space-y-1.5 animate-in fade-in slide-in-from-top-2 duration-200">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Schedule</label>
                      <div className="flex gap-4">
                        {['Per trip', 'Full Day'].map(s => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                                const desc = `${newItem.outsource_type} - ${newItem.location} - ${s}${newItem.vendor_name ? ` (${newItem.vendor_name})` : ''}`;
                                setNewItem({...newItem, truck_schedule: s, description: desc});
                            }}
                            className={`flex-1 py-3 rounded-xl text-xs font-bold uppercase tracking-widest transition-all border ${newItem.truck_schedule === s ? 'bg-blue-50 border-blue-200 text-blue-600' : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'}`}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Price</label>
                    <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">AED</span>
                        <input 
                            type="number" 
                            step="0.01"
                            min="0"
                            className="w-full pl-10 pr-3 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                            value={newItem.price} 
                            onChange={e => setNewItem({...newItem, price: parseFloat(e.target.value) || 0})} 
                        />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Auto-Generated Description *</label>
                    <input 
                        required
                        type="text" 
                        className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                        value={newItem.description} 
                        onChange={e => setNewItem({...newItem, description: e.target.value})} 
                        placeholder="e.g. 3 Ton Truck - Dubai - Full Day" 
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
                  <div className="grid grid-cols-2 gap-6">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Item Code</label>
                        <input 
                            type="text" 
                            className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                            value={newItem.code} 
                            onChange={e => setNewItem({...newItem, code: e.target.value})} 
                            placeholder="PKG 10..." 
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Unit of Issue</label>
                        <select 
                            className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                            value={newItem.unit} 
                            onChange={e => setNewItem({...newItem, unit: e.target.value})}
                        >
                            <option value="PCS">PCS</option>
                            <option value="ROL">ROL</option>
                            <option value="KGs">KGs</option>
                            <option value="EA">EA</option>
                            <option value="SET">SET</option>
                            <option value="HR">HR (Manpower)</option>
                            <option value="DAY">DAY (Manpower)</option>
                            <option value="TRIP">TRIP (Truck)</option>
                        </select>
                      </div>
                  </div>
                  
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Description *</label>
                    <input 
                        required
                        type="text" 
                        className="w-full px-5 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                        value={newItem.description} 
                        onChange={e => setNewItem({...newItem, description: e.target.value})} 
                        placeholder="e.g. Large Carton 60x60x60" 
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Price</label>
                        <div className="relative">
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">AED</span>
                            <input 
                                type="number" 
                                step="0.01"
                                min="0"
                                className="w-full pl-10 pr-3 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                                value={newItem.price} 
                                onChange={e => setNewItem({...newItem, price: parseFloat(e.target.value) || 0})} 
                            />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Opening Stock</label>
                        <input 
                            type="number" 
                            min="0"
                            className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none" 
                            value={newItem.opening_stock} 
                            onChange={e => setNewItem({...newItem, opening_stock: parseInt(e.target.value) || 0})} 
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Critical Limit</label>
                        <input 
                            type="number" 
                            min="0"
                            className="w-full px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold focus:ring-1 focus:ring-blue-500 outline-none text-rose-600" 
                            value={newItem.critical_stock} 
                            onChange={e => setNewItem({...newItem, critical_stock: parseInt(e.target.value) || 0})} 
                        />
                      </div>
                  </div>
                </div>
              )}

              <div className="pt-4 flex gap-4">
                <button type="button" onClick={() => setShowAddModal(false)} className="flex-1 py-4 font-bold text-slate-400 hover:text-slate-600 rounded-xl transition-all uppercase text-[10px] tracking-widest">Cancel</button>
                <button type="submit" className="flex-1 py-4 font-bold text-white bg-slate-900 rounded-xl shadow-lg hover:bg-slate-800 transition-all uppercase text-[10px] tracking-widest flex items-center justify-center gap-2">
                    <Plus className="w-4 h-4" /> Add Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Price History Modal */}
      {showPriceModal && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-100">
            <div className="p-6 border-b border-slate-50 flex justify-between items-center bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center">
                  <Calculator className="w-5 h-5 text-blue-600" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">Update Rate</h3>
                  <p className="text-xs text-slate-500">Set month-wise pricing</p>
                </div>
              </div>
              <button onClick={() => setShowPriceModal(null)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">New Rate (AED)</label>
                <input
                  type="number"
                  value={newPrice}
                  onChange={(e) => setNewPrice(Number(e.target.value))}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Effective Date</label>
                <input
                  type="date"
                  value={priceEffectiveDate}
                  onChange={(e) => setPriceEffectiveDate(e.target.value)}
                  className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none transition-all font-bold"
                />
              </div>

              {/* History List */}
              <div className="mt-6">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Price History</h4>
                <div className="max-h-40 overflow-y-auto space-y-2 pr-2">
                    {priceHistory[showPriceModal]?.map((ph, idx) => (
                        <div key={ph.id} className="flex justify-between items-center p-2 bg-slate-50 rounded-lg border border-slate-100">
                            <span className="text-xs font-bold text-slate-700">AED {ph.price.toFixed(2)}</span>
                            <span className="text-[10px] text-slate-500">{ph.effective_date}</span>
                        </div>
                    )) || <p className="text-xs text-slate-400 italic">No history found</p>}
                </div>
              </div>
            </div>

            <div className="p-6 bg-slate-50 flex gap-3">
              <button
                onClick={() => setShowPriceModal(null)}
                className="flex-1 px-4 py-3 text-slate-600 font-bold text-xs hover:bg-slate-200 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleUpdatePrice}
                className="flex-1 px-4 py-3 bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 rounded-xl shadow-lg shadow-blue-200 transition-all"
              >
                Update Rate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Purchase Modal */}
      {showPurchaseModal && selectedItemForPurchase && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
            <div className="p-8 border-b bg-white flex justify-between items-center">
              <div>
                <h3 className="text-xl font-bold text-slate-800 uppercase tracking-widest">Add Purchase</h3>
                <p className="text-sm text-slate-400 font-medium">{selectedItemForPurchase.description}</p>
              </div>
              <button onClick={() => setShowPurchaseModal(false)} className="p-2 hover:bg-slate-50 rounded-xl transition-all text-slate-400"><X className="w-6 h-6" /></button>
            </div>
            
            <form onSubmit={handleAddPurchase} className="p-8 space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Quantity</label>
                  <input 
                    type="number" 
                    required
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500"
                    value={purchaseQty}
                    onChange={(e) => setPurchaseQty(e.target.value)}
                    placeholder="Qty"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Date</label>
                  <input 
                    type="date" 
                    required
                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-blue-500"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="bg-blue-50 p-4 rounded-2xl border border-blue-100">
                <div className="flex items-center gap-3">
                  <Package className="w-5 h-5 text-blue-600" />
                  <div>
                    <p className="text-[10px] font-bold text-blue-900 uppercase tracking-widest">New Stock Level</p>
                    <p className="text-lg font-bold text-blue-600">
                      {selectedItemForPurchase.stock} + {parseInt(purchaseQty) || 0} = {selectedItemForPurchase.stock + (parseInt(purchaseQty) || 0)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button 
                  type="button"
                  onClick={() => setShowPurchaseModal(false)}
                  className="flex-1 px-6 py-3 border border-slate-200 text-slate-500 font-bold rounded-xl hover:bg-slate-50 transition-all uppercase text-[11px] tracking-widest"
                >
                  Cancel
                </button>
                <button 
                  type="submit"
                  className="flex-1 px-6 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-200 uppercase text-[11px] tracking-widest"
                >
                  Confirm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Sheet Confirmation Modal */}
      {showDeleteSheetConfirm && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
            <div className="p-8 text-center">
              <div className="w-16 h-16 bg-rose-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <Trash2 className="w-8 h-8 text-rose-600" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-2">Delete Cost Sheet?</h3>
              <p className="text-sm text-slate-500 leading-relaxed">
                Are you sure you want to delete this cost sheet? This will <span className="font-bold text-rose-600">reverse all stock deductions</span> associated with this job.
              </p>
            </div>
            <div className="p-6 bg-slate-50 flex gap-3">
              <button
                onClick={() => setShowDeleteSheetConfirm(false)}
                className="flex-1 px-4 py-3 text-slate-600 font-bold text-xs hover:bg-slate-200 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteSheet}
                className="flex-1 px-4 py-3 bg-rose-600 text-white font-bold text-xs hover:bg-rose-700 rounded-xl shadow-lg shadow-rose-200 transition-all"
              >
                Delete & Revert
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generic Confirmation Modal */}
      {genericConfirm && (
        <div className="fixed inset-0 z-[115] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
            <div className="p-8 text-center">
              <div className="w-16 h-16 bg-blue-50 rounded-full flex items-center justify-center mx-auto mb-6">
                <Info className="w-8 h-8 text-blue-600" />
              </div>
              <h3 className="text-xl font-bold text-slate-800 mb-2">{genericConfirm.title}</h3>
              <p className="text-sm text-slate-500 leading-relaxed">{genericConfirm.message}</p>
            </div>
            <div className="p-6 bg-slate-50 flex gap-3">
              <button
                onClick={() => setGenericConfirm(null)}
                className="flex-1 px-4 py-3 text-slate-600 font-bold text-xs hover:bg-slate-200 rounded-xl transition-all"
              >
                Cancel
              </button>
              <button
                onClick={genericConfirm.onConfirm}
                className="flex-1 px-4 py-3 bg-blue-600 text-white font-bold text-xs hover:bg-blue-700 rounded-xl shadow-lg shadow-blue-200 transition-all"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary Modal */}
      {showSummaryModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] w-full max-w-4xl max-h-[85vh] overflow-hidden shadow-2xl flex flex-col scale-in-center">
            <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-white">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-blue-50 rounded-2xl flex items-center justify-center">
                  <BarChart2 className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 leading-none">Job Costing Summary</h3>
                  <p className="text-slate-400 text-xs font-bold mt-1 uppercase tracking-widest">Aggregate report of all finalized jobs</p>
                </div>
              </div>
              <button 
                onClick={() => setShowSummaryModal(false)}
                className="p-3 hover:bg-slate-100 rounded-xl transition-all"
              >
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            
            <div className="flex-1 overflow-y-auto p-8 custom-scrollbar bg-slate-50/50">
              <div className="grid gap-3">
                {summaryData.length > 0 ? (
                  summaryData.map((data, idx) => {
                    const cbm = Number(data.cbm || 0);
                    const cost = Number(data.totalCost || 0);
                    let threshold = Infinity;
                    
                    if (data.category === 'Export') threshold = cbm * 50 + 200;
                    else if (data.category === 'Domestic') threshold = cbm * 35 + 200;
                    else if (data.category === 'Storage') threshold = cbm * 40 + 200;
                    
                    const isOverBudget = cost > threshold;

                    return (
                      <div key={idx} className={`flex flex-col md:flex-row md:items-center justify-between p-5 bg-white border rounded-2xl transition-all group ${isOverBudget ? 'border-rose-200 bg-rose-50/30' : 'border-slate-200 hover:border-blue-400 hover:shadow-lg hover:shadow-blue-500/5'}`}>
                        <div className="flex items-center gap-5">
                          <div className={`w-10 h-10 rounded-xl border flex items-center justify-center font-black text-xs transition-all ${isOverBudget ? 'bg-rose-100 text-rose-600 border-rose-200' : 'bg-slate-50 text-slate-400 border-slate-100 group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600'}`}>
                            {idx + 1}
                          </div>
                          <div className="flex flex-col">
                            <div className="flex items-center flex-wrap gap-2">
                               <span className={`text-sm font-black px-2 py-0.5 rounded-lg ${isOverBudget ? 'bg-rose-600 text-white' : 'bg-slate-900/5 text-slate-900'}`}>{data.jobId}</span>
                               <span className="text-slate-300 font-light">•</span>
                               <span className="text-sm font-black text-slate-700">{data.shipperName}</span>
                               {isOverBudget && (
                                 <span className="flex items-center gap-1 px-2 py-0.5 bg-rose-600 text-white text-[8px] font-black uppercase rounded-full shadow-sm animate-pulse">
                                   <AlertTriangle className="w-2.5 h-2.5" /> High Cost
                                 </span>
                               )}
                            </div>
                            <div className="flex items-center gap-3 mt-2">
                               <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white rounded-lg border border-slate-100 shadow-sm">
                                 <Package className="w-3 h-3 text-slate-400" />
                                 <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                   {cbm.toFixed(2)} CBM
                                 </span>
                               </div>
                               <div className="flex items-center gap-1.5 px-2.5 py-1 bg-white rounded-lg border border-slate-100 shadow-sm">
                                 <MapPin className="w-3 h-3 text-slate-400" />
                                 <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                                   {data.category}
                                 </span>
                               </div>
                            </div>
                          </div>
                        </div>
                        <div className="mt-4 md:mt-0 flex flex-col items-end">
                          <div className={`text-sm font-black px-5 py-2.5 rounded-2xl border shadow-sm transition-all ${isOverBudget ? 'text-white bg-rose-600 border-rose-500 shadow-rose-200' : 'text-emerald-600 bg-emerald-50 border-emerald-100 shadow-emerald-500/5 group-hover:bg-emerald-600 group-hover:text-white'}`}>
                            {cost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-[9px] opacity-70">AED</span>
                          </div>
                          {isOverBudget && (
                            <span className="text-[9px] font-bold text-rose-500 mt-1 uppercase tracking-widest">
                              Exceeds {threshold.toFixed(2)} Limit
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="text-center py-20">
                    <div className="w-20 h-20 bg-slate-100 rounded-3xl flex items-center justify-center mx-auto mb-6">
                      <BarChart2 className="w-10 h-10 text-slate-300" />
                    </div>
                    <p className="font-black text-slate-400 uppercase tracking-widest text-xs">No job records found in the system</p>
                  </div>
                )}
              </div>
            </div>

            <div className="p-8 bg-white border-t border-slate-100 flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-4 p-4 bg-emerald-50 rounded-2xl border border-emerald-100">
                <div className="w-10 h-10 bg-emerald-600 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-200">
                  <Calculator className="w-5 h-5 text-white" />
                </div>
                <div className="flex flex-col">
                   <span className="text-[10px] font-black text-emerald-700/60 uppercase tracking-widest">Aggregate Job Cost</span>
                   <span className="text-2xl font-black text-emerald-700 leading-none mt-1">
                     {summaryData.reduce((acc, curr) => acc + curr.totalCost, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs">AED</span>
                   </span>
                </div>
              </div>
              <button 
                onClick={() => setShowSummaryModal(false)}
                className="w-full md:w-auto px-10 py-4 bg-slate-900 text-white font-black uppercase text-xs tracking-widest rounded-2xl hover:bg-slate-800 hover:shadow-xl hover:-translate-y-1 transition-all active:translate-y-0"
              >
                Close Summary
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Purchase Reversal Confirmation Modal (Admin only) */}
      {reversePurchaseTarget && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden border border-slate-100 flex flex-col scale-in-center">
            <div className="p-6 bg-gradient-to-r from-rose-50 to-amber-50 border-b border-rose-100 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-md shadow-rose-200">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800 tracking-tight flex items-center gap-2">
                    Reverse Material Purchase
                  </h3>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600">
                    Administrator Privilege
                  </span>
                </div>
              </div>
              <button 
                onClick={() => setReversePurchaseTarget(null)}
                className="p-2 hover:bg-white/80 rounded-xl text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Item</span>
                  <span className="text-xs font-black text-slate-800">{reversePurchaseTarget.item.description}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Item Code</span>
                  <span className="text-xs font-mono font-bold text-slate-600">{reversePurchaseTarget.item.code || '-'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Purchase Date</span>
                  <span className="text-xs font-bold text-slate-700">{reversePurchaseTarget.purchase.purchase_date}</span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-200/60 pt-2">
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Quantity to Deduct</span>
                  <span className="text-sm font-black text-rose-600">-{reversePurchaseTarget.purchase.quantity} {reversePurchaseTarget.item.unit || 'units'}</span>
                </div>
              </div>

              {/* Stock Impact Preview */}
              <div className="grid grid-cols-2 gap-3 p-4 bg-rose-50/50 rounded-2xl border border-rose-100">
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block mb-0.5">Current Stock</span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-black text-slate-800">{reversePurchaseTarget.item.stock}</span>
                    <span className="text-xs font-bold text-slate-400">→</span>
                    <span className="text-lg font-black text-rose-600">
                      {Math.max(0, reversePurchaseTarget.item.stock - reversePurchaseTarget.purchase.quantity)}
                    </span>
                  </div>
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase text-slate-400 block mb-0.5">Purchased Stock</span>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-lg font-black text-blue-600">{reversePurchaseTarget.item.purchased_stock}</span>
                    <span className="text-xs font-bold text-slate-400">→</span>
                    <span className="text-lg font-black text-slate-800">
                      {Math.max(0, reversePurchaseTarget.item.purchased_stock - reversePurchaseTarget.purchase.quantity)}
                    </span>
                  </div>
                </div>
              </div>

              {reversePurchaseTarget.item.stock < reversePurchaseTarget.purchase.quantity && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>
                    Current stock is lower than this purchase quantity (material has already been partially consumed). Reversing will set current stock to 0.
                  </span>
                </div>
              )}

              <p className="text-xs text-slate-500 font-medium">
                Are you sure you want to reverse this purchase? This will permanently delete the purchase record from the database and reduce stock accordingly.
              </p>
            </div>

            <div className="p-6 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setReversePurchaseTarget(null)}
                disabled={isReversingPurchase}
                className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleExecutePurchaseReversal}
                disabled={isReversingPurchase}
                className="px-6 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-rose-200 disabled:opacity-50 cursor-pointer"
              >
                {isReversingPurchase ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                <span>{isReversingPurchase ? 'Reversing...' : 'Confirm Reversal'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* All Purchases Audit & Reversals Modal */}
      {showAllPurchasesModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[105] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-[2rem] w-full max-w-4xl max-h-[85vh] shadow-2xl overflow-hidden border border-slate-100 flex flex-col scale-in-center">
            <div className="p-6 sm:p-8 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-600">
                  <History className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-slate-900 leading-none">
                    Inventory Purchases Audit Log
                  </h3>
                  <p className="text-slate-400 text-xs font-bold mt-1 uppercase tracking-wider">
                    {BRANCHES[activeBranch]?.name || activeBranch} Hub • All Recorded Material Inflows
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search item or date..."
                    value={purchaseSearchTerm}
                    onChange={(e) => setPurchaseSearchTerm(e.target.value)}
                    className="pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 w-48 sm:w-64"
                  />
                </div>
                <button
                  onClick={() => setShowAllPurchasesModal(false)}
                  className="p-2.5 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 custom-scrollbar bg-slate-50/50">
              {(() => {
                const allList: Array<{ purchase: any; item: InventoryItem }> = [];
                items.forEach(item => {
                  const itemPurchases = purchases[item.id] || [];
                  itemPurchases.forEach(p => {
                    allList.push({ purchase: p, item });
                  });
                });

                allList.sort((a, b) => (b.purchase.purchase_date || '').localeCompare(a.purchase.purchase_date || ''));

                const filtered = allList.filter(({ purchase, item }) => {
                  const term = purchaseSearchTerm.toLowerCase();
                  if (!term) return true;
                  return (
                    (item.description || '').toLowerCase().includes(term) ||
                    (item.code || '').toLowerCase().includes(term) ||
                    (purchase.purchase_date || '').includes(term)
                  );
                });

                if (filtered.length === 0) {
                  return (
                    <div className="text-center py-16">
                      <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-4 text-slate-300">
                        <Package className="w-8 h-8" />
                      </div>
                      <p className="text-xs font-black text-slate-400 uppercase tracking-widest">
                        {allList.length === 0 ? 'No purchases have been recorded yet.' : 'No purchases match your search.'}
                      </p>
                    </div>
                  );
                }

                return (
                  <div className="space-y-2.5">
                    {filtered.map(({ purchase, item }) => (
                      <div 
                        key={purchase.id}
                        className="bg-white p-4 rounded-2xl border border-slate-200/80 hover:border-indigo-300 transition-all shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                      >
                        <div className="flex items-center gap-3.5">
                          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 font-black text-xs flex items-center justify-center shrink-0">
                            +{purchase.quantity}
                          </div>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-black text-slate-800">{item.description}</span>
                              <span className="text-[10px] font-mono font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                                {item.code || '-'}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-400 font-bold mt-1">
                              <span>Date: <strong className="text-slate-600">{purchase.purchase_date}</strong></span>
                              <span>•</span>
                              <span>Current Stock: <strong className="text-slate-700">{item.stock} {item.unit}</strong></span>
                              <span>•</span>
                              <span>Total Purchased: <strong className="text-blue-600">{item.purchased_stock}</strong></span>
                            </div>
                          </div>
                        </div>

                        {canReversePurchase && (
                          <button
                            type="button"
                            onClick={() => setReversePurchaseTarget({ purchase, item })}
                            className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all border border-rose-200/80 cursor-pointer self-start sm:self-auto shrink-0 shadow-2xs"
                            title="Reverse this purchase (Admin Only)"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-rose-600" />
                            <span>Reverse Purchase</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            <div className="p-6 bg-white border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">
                {canReversePurchase ? 'Admins can reverse any purchase to deduct stock and update records.' : 'Purchase history audit log.'}
              </span>
              <button
                onClick={() => setShowAllPurchasesModal(false)}
                className="px-6 py-2.5 bg-slate-900 text-white font-black uppercase text-xs tracking-wider rounded-xl hover:bg-slate-800 transition-all cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Stock Report Selector & Downloader Modal */}
      {showMonthlyReportModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[115] flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-[2rem] w-full max-w-xl shadow-2xl overflow-hidden border border-slate-100 flex flex-col scale-in-center">
            {/* Header */}
            <div className="p-6 bg-gradient-to-r from-indigo-50 to-blue-50 border-b border-indigo-100/80 flex items-center justify-between">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-200 shrink-0">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-slate-900 tracking-tight leading-none">
                    Monthly Stock Report
                  </h3>
                  <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider mt-1">
                    Beginning of Month (1st) & End of Month Stock Reconciliation
                  </p>
                </div>
              </div>
              <button 
                onClick={() => setShowMonthlyReportModal(false)}
                className="p-2 hover:bg-white/80 rounded-xl text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 sm:p-7 space-y-6">
              {/* Month Picker Control */}
              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider block">
                  Select Target Month & Year
                </label>
                <div className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <Calendar className="w-4 h-4 text-indigo-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input 
                      type="month"
                      value={selectedReportMonth}
                      onChange={(e) => setSelectedReportMonth(e.target.value)}
                      className="w-full pl-10 pr-4 py-3 bg-slate-50 border-2 border-indigo-100 rounded-xl text-sm font-black text-slate-800 outline-none focus:border-indigo-500 transition-colors cursor-pointer"
                    />
                  </div>
                  <span className="text-xs font-black px-3 py-2.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {formatMonthLabel(selectedReportMonth)}
                  </span>
                </div>
              </div>

              {/* Quick Preset Buttons */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">
                  Quick Select Month
                </span>
                <div className="flex flex-wrap gap-2">
                  {getRecentMonthsList().slice(0, 6).map((m) => {
                    const isSelected = selectedReportMonth === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        onClick={() => setSelectedReportMonth(m.value)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Preview Card */}
              {(() => {
                const [y, m] = (selectedReportMonth || '').split('-').map(Number);
                const firstStr = y && m ? `01/${String(m).padStart(2, '0')}/${y}` : '-';
                const lastDayNum = y && m ? new Date(y, m, 0).getDate() : 30;
                const lastStr = y && m ? `${String(lastDayNum).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}` : '-';

                return (
                  <div className="p-4 sm:p-5 bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 rounded-2xl border border-indigo-100 space-y-3 shadow-xs">
                    <div className="flex items-center justify-between border-b border-indigo-100/60 pb-2.5">
                      <span className="text-xs font-black text-indigo-950 uppercase tracking-wide">
                        Report Period Breakdown
                      </span>
                      <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                        {BRANCHES[activeBranch]?.name || activeBranch} Hub
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-left">
                      <div className="p-3 bg-white rounded-xl border border-slate-100 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Beginning of Month
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-sm font-black text-slate-800">{firstStr}</span>
                          <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">1st Day</span>
                        </div>
                        <p className="text-[10px] text-slate-500 font-medium mt-1">
                          Opening stock as of 00:00
                        </p>
                      </div>

                      <div className="p-3 bg-white rounded-xl border border-slate-100 shadow-2xs">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          End of Month
                        </span>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-sm font-black text-slate-800">{lastStr}</span>
                          <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded">Month End</span>
                        </div>
                        <p className="text-[10px] text-slate-500 font-medium mt-1">
                          Closing stock balance as of 23:59
                        </p>
                      </div>
                    </div>

                    <div className="p-2.5 bg-indigo-50/50 rounded-xl border border-indigo-100/50 text-[11px] text-slate-600 font-medium flex items-center justify-between">
                      <span>Formula: <strong>Beginning Stock + Inflow - Consumed = Ending Stock</strong></span>
                      <span className="text-[10px] font-bold text-indigo-700 bg-white px-2 py-0.5 rounded shadow-2xs">{items.length} Materials</span>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Footer Buttons */}
            <div className="p-6 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowMonthlyReportModal(false)}
                disabled={isExporting}
                className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleExportMonthlyStockReport(selectedReportMonth);
                  setShowMonthlyReportModal(false);
                }}
                disabled={isExporting}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-indigo-200 disabled:opacity-50 cursor-pointer"
              >
                {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                <span>{isExporting ? 'Generating Report...' : `Download ${formatMonthLabel(selectedReportMonth)} Report`}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Third-Party Vendor Labour Excel Report Modal */}
      {showLabourReportModal && (() => {
        const currency = getBranchDetails(activeBranch || 'UAE').currency || 'AED';
        const previewGroups = labourRawSources
          ? buildLabourReportData(labourRawSources, selectedLabourVendor, reportStartDate, reportEndDate)
          : [];
        const previewTotalJobs = previewGroups.reduce((sum, vg) => sum + vg.jobsMap.size, 0);
        const previewTotalQty = previewGroups.reduce((sum, vg) => sum + vg.totalQty, 0);
        const previewTotalAmount = previewGroups.reduce((sum, vg) => sum + vg.totalAmount, 0);

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[115] flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-[2rem] w-full max-w-3xl max-h-[90vh] shadow-2xl overflow-hidden border border-slate-100 flex flex-col">
              {/* Header */}
              <div className="p-6 bg-gradient-to-r from-blue-50 to-slate-50 border-b border-blue-100/80 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3.5">
                  <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shadow-md shadow-blue-200 shrink-0">
                    <ClipboardList className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-slate-900 tracking-tight leading-none">
                      Third-Party Labour Report
                    </h3>
                    <p className="text-[11px] font-bold text-blue-700 uppercase tracking-wider mt-1">
                      Select Third-Party Vendor • Separate Excel Sheet Export
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLabourReportModal(false)}
                  className="p-2 hover:bg-white/80 rounded-xl text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 sm:p-7 space-y-5 overflow-y-auto custom-scrollbar flex-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Vendor Dropdown List Box */}
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider block">
                      Third-Party Company / Vendor
                    </label>
                    <div className="relative">
                      <select
                        value={selectedLabourVendor}
                        onChange={(e) => setSelectedLabourVendor(e.target.value)}
                        className="w-full pl-4 pr-10 py-3 bg-slate-50 border-2 border-blue-100 rounded-xl text-sm font-black text-slate-800 outline-none focus:border-blue-500 transition-colors appearance-none cursor-pointer"
                      >
                        <option value="ALL">All Third-Party Vendors (Separate Sheet per Vendor)</option>
                        {availableLabourVendors.map(v => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-blue-600 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Period Picker */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-black text-slate-500 uppercase tracking-wider">
                        Report Date Range
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            setReportStartDate(new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]);
                            setReportEndDate(new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0]);
                          }}
                          className="text-[9px] font-black uppercase tracking-wider text-blue-600 hover:bg-blue-50 px-2 py-0.5 rounded-md cursor-pointer"
                        >
                          This Month
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const now = new Date();
                            setReportStartDate(new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0]);
                            setReportEndDate(new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0]);
                          }}
                          className="text-[9px] font-black uppercase tracking-wider text-slate-500 hover:bg-slate-100 px-2 py-0.5 rounded-md cursor-pointer"
                        >
                          Last Month
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 bg-slate-50 border-2 border-slate-200 rounded-xl px-3 py-2.5">
                      <Calendar className="w-4 h-4 text-blue-600 shrink-0" />
                      <input
                        type="date"
                        value={reportStartDate}
                        onChange={(e) => setReportStartDate(e.target.value)}
                        className="flex-1 text-xs font-black text-slate-800 bg-transparent outline-none cursor-pointer"
                      />
                      <span className="text-[10px] font-bold text-slate-400">to</span>
                      <input
                        type="date"
                        value={reportEndDate}
                        onChange={(e) => setReportEndDate(e.target.value)}
                        className="flex-1 text-xs font-black text-slate-800 bg-transparent outline-none cursor-pointer"
                      />
                    </div>
                  </div>
                </div>

                {/* Live Summary Stats */}
                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Jobs Matched</span>
                    <span className="text-lg font-black text-slate-900 mt-0.5 block">
                      {labourModalLoading ? '...' : previewTotalJobs}
                    </span>
                  </div>
                  <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">Total Qty Used</span>
                    <span className="text-lg font-black text-blue-700 mt-0.5 block">
                      {labourModalLoading ? '...' : previewTotalQty}
                    </span>
                  </div>
                  <div className="p-3.5 bg-emerald-50/70 rounded-2xl border border-emerald-100">
                    <span className="text-[10px] font-black text-emerald-700 uppercase tracking-wider block">Total Amount ({currency})</span>
                    <span className="text-lg font-black text-emerald-700 mt-0.5 block">
                      {labourModalLoading ? '...' : previewTotalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>

                {/* Live Preview Table */}
                <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                      Report Preview — Job Number / Shipper Name • Manpower Name: Qty Used / Total Amount
                    </span>
                    <span className="text-[10px] font-bold text-blue-600">
                      {selectedLabourVendor === 'ALL' ? `${previewGroups.length} Vendor Sheet(s)` : selectedLabourVendor}
                    </span>
                  </div>
                  <div className="max-h-64 overflow-y-auto custom-scrollbar">
                    {labourModalLoading ? (
                      <div className="py-10 flex items-center justify-center gap-2 text-xs font-bold text-slate-400">
                        <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> Loading cost sheets...
                      </div>
                    ) : previewGroups.length === 0 ? (
                      <div className="py-10 text-center text-xs font-bold text-slate-400">
                        No labour usage found for {selectedLabourVendor === 'ALL' ? 'any vendor' : selectedLabourVendor} in this date range.
                      </div>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50/80 text-[9px] font-black text-slate-400 uppercase tracking-wider border-b border-slate-100 sticky top-0">
                          <tr>
                            <th className="px-4 py-2.5">Job Number / Shipper Name</th>
                            <th className="px-4 py-2.5">Manpower Name</th>
                            <th className="px-4 py-2.5 text-right">Qty Used</th>
                            <th className="px-4 py-2.5 text-right">Total Amount ({currency})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {previewGroups.flatMap(vg =>
                            Array.from(vg.jobsMap.values()).map(jg => {
                              const mpEntries = Array.from(jg.manpowerMap.values());
                              return (
                                <tr key={`${vg.vendorName}-${jg.jobNo}`} className="hover:bg-slate-50/80 align-top">
                                  <td className="px-4 py-3">
                                    <div className="font-black text-slate-800">{jg.jobNo}</div>
                                    <div className="text-[11px] font-semibold text-slate-500">{jg.shipperName}</div>
                                    {selectedLabourVendor === 'ALL' && (
                                      <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[9px] font-black">
                                        {vg.vendorName}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-4 py-3 space-y-1">
                                    {mpEntries.map((mp, idx) => (
                                      <div key={idx} className="font-bold text-slate-700">
                                        {mp.manpowerName}
                                      </div>
                                    ))}
                                  </td>
                                  <td className="px-4 py-3 text-right space-y-1 font-mono font-black text-slate-800">
                                    {mpEntries.map((mp, idx) => (
                                      <div key={idx}>{mp.qtyUsed}</div>
                                    ))}
                                  </td>
                                  <td className="px-4 py-3 text-right space-y-1 font-mono font-black text-emerald-700">
                                    {mpEntries.map((mp, idx) => (
                                      <div key={idx}>{mp.totalAmount.toFixed(2)}</div>
                                    ))}
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-6 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowLabourReportModal(false)}
                  disabled={isExporting}
                  className="px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleExportOutsourceExcel(selectedLabourVendor)}
                  disabled={isExporting || labourModalLoading || previewGroups.length === 0}
                  className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-lg shadow-blue-200 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
                  <span>
                    {isExporting
                      ? 'Generating Excel...'
                      : selectedLabourVendor === 'ALL'
                        ? 'Download Separate Sheets Excel'
                        : `Download ${selectedLabourVendor} Excel`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Notification Toast */}
      {notification && (
        <div className={`fixed bottom-8 right-8 z-[120] flex items-center gap-3 px-6 py-4 rounded-2xl shadow-2xl animate-in slide-in-from-bottom-5 duration-300 ${
          notification.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
        }`}>
          {notification.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
          <span className="text-sm font-bold">{notification.message}</span>
          <button onClick={() => setNotification(null)} className="ml-2 p-1 hover:bg-white/20 rounded-lg transition-all">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};

export default Inventory;
