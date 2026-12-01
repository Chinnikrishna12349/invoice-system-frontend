import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getNextInvoiceNumber } from '../services/apiService';
import { Invoice, ServiceItem, BankDetails, CompanyInfo, Country } from '../types';
import { useCountry } from '../contexts/CountryContext';
import { calculateTax, getCurrencySymbol, formatCurrency } from '../services/countryPreferenceService';
import { useAuth } from '../contexts/AuthContext';
import { FROM_COMPANIES, TO_COMPANIES, TO_EMPLOYEES, DummyCompany, DummyClient } from '../src/data/dummyCompanies';
import { BankDetailsForm } from './BankDetailsForm';
import { CustomDropdown } from './CustomDropdown';
import { CustomDatePicker } from './CustomDatePicker';
import { getHiddenSenders, getHiddenClients, hideSender, hideClient } from '../src/utils/companyStorage';
import InvoiceLayout from '../src/components/InvoiceLayout';
import { ImageUpload } from './ImageUpload';
import { bankAccountService, BankAccount } from '../services/bankAccountService';
import visionAiStamp from '../src/assets/visionai-stamp.png';
import { mapInvoiceToLayoutProps } from '../src/utils/invoiceMapping';
import { validateCompanyName, COMPANY_NAME_VALIDATION_ERROR, validateEmployeeName, EMPLOYEE_NAME_VALIDATION_ERROR, validateEmail, validateSwiftCode, validatePhoneNumber, validateAddress, validateBankOrBranchName } from '../src/utils/validation';

interface InvoiceFormProps {
    onSave: (invoice: Invoice) => Promise<void>;
    selectedInvoice?: Invoice | null;
    copiedInvoice?: Invoice | null;
    clearSelection: () => void;
    clearCopiedInvoice?: () => void;
    invoices: Invoice[];
}
export const InvoiceForm: React.FC<InvoiceFormProps> = ({
    onSave,
    selectedInvoice,
    copiedInvoice,
    clearSelection,
    clearCopiedInvoice,
    invoices
}) => {
    const { t } = useTranslation();
    const { country, setCountry } = useCountry();
    const { user, companyInfo } = useAuth();

    // Dropdown States
    const [selectedFromId, setSelectedFromId] = useState<string>('');
    const [selectedToId, setSelectedToId] = useState<string>('');
    const [isOtherFrom, setIsOtherFrom] = useState(false);
    const [isOtherTo, setIsOtherTo] = useState(false);
    const [clientType, setClientType] = useState<'company' | 'employee'>('company'); // Added clientType

    // Bank Details State (Editable, defaults to From Company's bank)
    const [bankDetails, setBankDetails] = useState<BankDetails>({
        bankName: '',
        accountNumber: '',
        accountHolderName: '',
        ifscCode: '',
        swiftCode: '',
        bankCode: '',
        branchName: '',
        branchCode: '',
        accountType: 'Savings'
    });

    const [availableBankAccounts, setAvailableBankAccounts] = useState<BankAccount[]>([]);
    const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>('');

    const getInitialFormData = (currentCountry: Country) => {
        const defaultDate = new Date();
        const defaultDueDate = new Date(defaultDate);
        defaultDueDate.setDate(defaultDueDate.getDate() + 45);
        
        const formatLocalDate = (d: Date) => {
            const year = d.getFullYear();
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        };

        return {
        invoiceNumber: '',
        date: formatLocalDate(defaultDate),
        dueDate: formatLocalDate(defaultDueDate),
        poNumber: '',
        fromEmail: '',
        company: '',
        employeeName: '',
        employeeEmail: '',
        employeeAddress: '',
        employeeMobile: '',
        services: [{ id: `service-${Date.now()}`, description: '', shift: 'Day Shift', hours: 0, rate: 0, percentage: 100 }],
        taxRate: currentCountry === 'japan' ? 10 : 18,
        cgstRate: currentCountry === 'india' ? 9 : 0,
        sgstRate: currentCountry === 'india' ? 9 : 0,
        country: currentCountry,
        showConsumptionTax: currentCountry === 'japan',
        clientType: 'company' as const
        };
    };

    const [formData, setFormData] = useState<Partial<Invoice>>(getInitialFormData(country));

    // Track hidden companies
    const [hiddenSenderIds, setHiddenSenderIds] = useState<string[]>([]);
    const [hiddenClientIds, setHiddenClientIds] = useState<string[]>([]);

    // Load hidden companies on mount
    useEffect(() => {
        setHiddenSenderIds(getHiddenSenders());
        setHiddenClientIds(getHiddenClients());
    }, []);

    // Derive Dynamic Lists from existing invoices
    const dynamicSenders = useMemo(() => {
        const senders: (CompanyInfo & { fromEmail?: string })[] = [];
        const seenNames = new Set(FROM_COMPANIES.map(c => c.companyName.toLowerCase()));

        invoices.forEach(inv => {
            if (inv.companyInfo && inv.companyInfo.companyName) {
                const nameLower = inv.companyInfo.companyName.toLowerCase();
                if (!seenNames.has(nameLower)) {
                    senders.push({ 
                        ...inv.companyInfo, 
                        signatureUrl: inv.companyInfo.signatureUrl || inv.signatureUrl,
                        fromEmail: inv.fromEmail 
                    });
                    seenNames.add(nameLower);
                }
            }
        });
        return senders;
    }, [invoices]);

    const { dynamicClientCompanies, dynamicClientEmployees } = useMemo(() => {
        const companies: DummyClient[] = [];
        const employees: DummyClient[] = [];

        // Sets to track duplicates
        const seenCompanies = new Set(TO_COMPANIES.map(c => c.companyName.toLowerCase()));
        const seenEmployees = new Set(TO_EMPLOYEES.map(c => c.companyName.toLowerCase()));

        invoices.forEach(inv => {
            if (inv.employeeName) {
                const nameLower = inv.employeeName.toLowerCase();
                const type = inv.clientType || 'company'; // Default to company for old invoices

                const clientObj: DummyClient = {
                    id: `dynamic-client-${nameLower}`,
                    companyName: inv.employeeName,
                    address: inv.employeeAddress || '',
                    email: inv.employeeEmail || '',
                    phone: inv.employeeMobile || '',
                    contactPerson: '',
                    country: (inv.country || 'india') as 'india' | 'japan',
                    // Extract bank details from the invoice's saved company info (which contains the bank details used)
                    bankDetails: inv.companyInfo?.bankDetails
                };

                if (type === 'company' && !seenCompanies.has(nameLower)) {
                    // Filter out unwanted companies as per request
                    if (nameLower !== 'pavan' && nameLower !== 'kamal') {
                        companies.push(clientObj);
                        seenCompanies.add(nameLower);
                    }
                } else if (type === 'employee' && !seenEmployees.has(nameLower)) {
                    employees.push(clientObj);
                    seenEmployees.add(nameLower);
                }
            }
        });
        return { dynamicClientCompanies: companies, dynamicClientEmployees: employees };
    }, [invoices]);

    // Filter out hidden companies
    const visibleFromCompanies = useMemo(() => {
        return FROM_COMPANIES.filter(c => !hiddenSenderIds.includes(c.id));
    }, [hiddenSenderIds]);

    const visibleDynamicSenders = useMemo(() => {
        return dynamicSenders.filter(c => !hiddenSenderIds.includes(`dynamic-from-${c.companyName}`));
    }, [dynamicSenders, hiddenSenderIds]);

    const visibleToCompanies = useMemo(() => {
        return TO_COMPANIES.filter(c => !hiddenClientIds.includes(c.id));
    }, [hiddenClientIds]);

    const visibleDynamicCompanies = useMemo(() => {
        return dynamicClientCompanies.filter(c => !hiddenClientIds.includes(c.id));
    }, [dynamicClientCompanies, hiddenClientIds]);

    const visibleDynamicEmployees = useMemo(() => {
        return dynamicClientEmployees.filter(c => !hiddenClientIds.includes(c.id));
    }, [dynamicClientEmployees, hiddenClientIds]);

    const [showTaxToggle, setShowTaxToggle] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [showPreview, setShowPreview] = useState(false);
    const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);
    const [previewError, setPreviewError] = useState<string | null>(null);

    const [errors, setErrors] = useState<Record<string, string>>({});
    const [draftRestored, setDraftRestored] = useState(false);

    // State for custom logo and signature files
    const [customLogoFile, setCustomLogoFile] = useState<File | null>(null);
    const [customSignatureFile, setCustomSignatureFile] = useState<File | null>(null);


    // Fetch bank accounts from separate system
    useEffect(() => {
        const fetchBankAccounts = async () => {
            if (user?.id) {
                try {
                    const accounts = await bankAccountService.getAll(user.id);
                    setAvailableBankAccounts(accounts);
                } catch (err) {
                    console.error("Failed to fetch bank accounts", err);
                }
            }
        };
        fetchBankAccounts();
    }, [user?.id]);


    const generateDynamicPrefix = (name: string): string => {
        if (!name.trim()) return 'INV-';
        const words = name.trim().split(/\s+/);
        let prefix = '';
        if (words.length >= 2) {
            prefix = (words[0][0] + words[1][0]).toUpperCase();
        } else {
            prefix = name.trim().substring(0, 3).toUpperCase();
        }
        return `INV-${prefix}-`;
    };

    const formatLocalDate = (d: Date): string => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const computeCopiedDates = (origDateStr?: string, origDueDateStr?: string): { date: string; dueDate: string } => {
        const today = new Date();
        let termDays = 45;

        if (origDateStr && origDueDateStr) {
            const parseSimple = (s: string) => {
                const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
                if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
                const d = new Date(s);
                return isNaN(d.getTime()) ? null : d;
            };
            const d1 = parseSimple(origDateStr);
            const d2 = parseSimple(origDueDateStr);
            if (d1 && d2) {
                const diff = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
                if (diff >= 0 && diff <= 365) {
                    termDays = diff;
                }
            }
        }

        const newDueDate = new Date(today);
        newDueDate.setDate(newDueDate.getDate() + termDays);

        return {
            date: formatLocalDate(today),
            dueDate: formatLocalDate(newDueDate)
        };
    };

    const prevCountryRef = useRef<Country>(country);
    const skipNextCountryResetRef = useRef(false);
    const lastHydratedModeKeyRef = useRef<string | null>(null);

    // Initialize/Reset Logic (Create, Edit, or Copy mode)
    useEffect(() => {
        const sourceInvoice = selectedInvoice || copiedInvoice || null;
        const mode: 'edit' | 'copy' | 'new' = selectedInvoice ? 'edit' : (copiedInvoice ? 'copy' : 'new');
        const modeKey = sourceInvoice ? `${mode}:${sourceInvoice.id || sourceInvoice.invoiceNumber || 'item'}` : 'new';

        if (!sourceInvoice) {
            // Avoid resetting user input when background invoice list finishes loading
            if (lastHydratedModeKeyRef.current === 'new') {
                return;
            }
            lastHydratedModeKeyRef.current = 'new';

            const draft = localStorage.getItem('draftInvoice');
            if (draft) {
                try {
                    const parsedDraft = JSON.parse(draft);
                    setFormData(parsedDraft);
                    setDraftRestored(true);
                    if (parsedDraft.companyInfo?.bankDetails) {
                        setBankDetails(parsedDraft.companyInfo.bankDetails);
                    }
                    setClientType(parsedDraft.clientType || 'company');
                    setIsOtherFrom(true);
                    setIsOtherTo(true);
                    setSelectedFromId('other');
                    setSelectedToId('other');
                    setShowTaxToggle(country === 'japan');
                    return; // Exit early to prevent resetting form data
                } catch (e) {
                    console.error("Failed to parse draft", e);
                }
            }

            setFormData(getInitialFormData(country));
            setBankDetails({
                bankName: '',
                accountNumber: '',
                accountHolderName: '',
                ifscCode: '',
                swiftCode: '',
                bankCode: '',
                branchName: '',
                branchCode: '',
                accountType: ''
            });
            setSelectedBankAccountId('');
            setSelectedFromId('');
            setSelectedToId('');
            setIsOtherFrom(false);
            setIsOtherTo(false);
            setClientType('company');
            setShowTaxToggle(country === 'japan');
            return;
        }

        // Resolve Sender (From) dropdown match
        const invoiceFrom = sourceInvoice.companyInfo;
        const senderNameToMatch = (invoiceFrom?.companyName || sourceInvoice.company || '').trim();
        let finalCompany = sourceInvoice.company || (invoiceFrom?.companyName || '');
        let resolvedInvoiceFormat = invoiceFrom?.invoiceFormat || '';
        let matchedFromCompany: DummyCompany | undefined;
        let matchedDynamicSender: (CompanyInfo & { fromEmail?: string }) | undefined;

        if (senderNameToMatch) {
            const senderNameLower = senderNameToMatch.toLowerCase();
            matchedFromCompany = FROM_COMPANIES.find(c => c.companyName.toLowerCase() === senderNameLower);
            matchedDynamicSender = dynamicSenders.find(c => c.companyName.toLowerCase() === senderNameLower);

            if (matchedFromCompany) {
                setSelectedFromId(matchedFromCompany.id);
                setIsOtherFrom(false);
                finalCompany = matchedFromCompany.companyName;
                if (!resolvedInvoiceFormat) resolvedInvoiceFormat = matchedFromCompany.invoiceFormat;
            } else if (matchedDynamicSender) {
                const dynamicId = `dynamic-from-${matchedDynamicSender.companyName}`;
                setSelectedFromId(dynamicId);
                setIsOtherFrom(false);
                finalCompany = matchedDynamicSender.companyName;
                if (!resolvedInvoiceFormat) resolvedInvoiceFormat = generateDynamicPrefix(matchedDynamicSender.companyName);
            } else {
                setSelectedFromId('other');
                setIsOtherFrom(true);
                finalCompany = senderNameToMatch;
                if (!resolvedInvoiceFormat) {
                    const numMatch = sourceInvoice.invoiceNumber?.match(/^(.*?)(\d+)$/);
                    resolvedInvoiceFormat = numMatch ? numMatch[1] : generateDynamicPrefix(finalCompany);
                }
            }
        }

        // Resolve Recipient (To) dropdown match
        const employeeMatch = TO_EMPLOYEES.find(c => c.companyName === sourceInvoice.employeeName) ||
            dynamicClientEmployees.find(c => c.companyName === sourceInvoice.employeeName);
        const companyMatch = TO_COMPANIES.find(c => c.companyName === sourceInvoice.employeeName) ||
            dynamicClientCompanies.find(c => c.companyName === sourceInvoice.employeeName);

        if (employeeMatch) {
            setClientType('employee');
            setSelectedToId(employeeMatch.id);
            setIsOtherTo(false);
        } else if (companyMatch) {
            setClientType('company');
            setSelectedToId(companyMatch.id);
            setIsOtherTo(false);
        } else {
            setClientType(sourceInvoice.clientType || 'company');
            setIsOtherTo(true);
            setSelectedToId('other');
        }

        // If this exact invoice was already hydrated, only refresh dropdown selections above
        if (lastHydratedModeKeyRef.current === modeKey) {
            return;
        }
        lastHydratedModeKeyRef.current = modeKey;

        setSelectedBankAccountId('');
        setErrors({});
        setDraftRestored(false);

        const normalizeBankDetails = (b?: Partial<BankDetails> | null): BankDetails => ({
            bankName: b?.bankName || '',
            accountNumber: b?.accountNumber || '',
            accountHolderName: b?.accountHolderName || '',
            ifscCode: b?.ifscCode || '',
            swiftCode: b?.swiftCode || '',
            bankCode: b?.bankCode || '',
            branchName: b?.branchName || '',
            branchCode: b?.branchCode || '',
            accountType: b?.accountType || ''
        });

        const baseBank = invoiceFrom?.bankDetails
            ? normalizeBankDetails(invoiceFrom.bankDetails)
            : normalizeBankDetails(matchedFromCompany?.bankDetails || matchedDynamicSender?.bankDetails);

        // Enrich any missing bank fields (e.g., swiftCode / bankCode) from matching company default or saved bank account
        const fallbackBankSource =
            (matchedFromCompany?.bankDetails &&
                (matchedFromCompany.bankDetails.accountNumber === baseBank.accountNumber ||
                    matchedFromCompany.bankDetails.bankName?.toLowerCase() === baseBank.bankName?.toLowerCase())
                ? matchedFromCompany.bankDetails
                : undefined) ||
            availableBankAccounts.find(acc =>
                baseBank.accountNumber &&
                acc.accountNumber?.trim() === baseBank.accountNumber.trim()
            );

        if (fallbackBankSource) {
            setBankDetails({
                bankName: baseBank.bankName || fallbackBankSource.bankName || '',
                accountNumber: baseBank.accountNumber || fallbackBankSource.accountNumber || '',
                accountHolderName: baseBank.accountHolderName || fallbackBankSource.accountHolderName || '',
                ifscCode: baseBank.ifscCode || fallbackBankSource.ifscCode || '',
                swiftCode: baseBank.swiftCode || fallbackBankSource.swiftCode || '',
                bankCode: baseBank.bankCode || fallbackBankSource.bankCode || '',
                branchName: baseBank.branchName || fallbackBankSource.branchName || '',
                branchCode: baseBank.branchCode || fallbackBankSource.branchCode || '',
                accountType: baseBank.accountType || fallbackBankSource.accountType || ''
            });
            const matchedId = (fallbackBankSource as BankAccount).id;
            if (typeof matchedId === 'string' && matchedId) {
                setSelectedBankAccountId(matchedId);
            }
        } else {
            setBankDetails(baseBank);
        }

        const resolvedFromEmail =
            sourceInvoice.fromEmail?.trim() ||
            invoiceFrom?.fromEmail?.trim() ||
            matchedFromCompany?.fromEmail?.trim() ||
            matchedDynamicSender?.fromEmail?.trim() ||
            (companyInfo?.companyName?.toLowerCase() === finalCompany.toLowerCase() ? companyInfo?.fromEmail?.trim() : '') ||
            '';

        const resolvedCompanyInfo: CompanyInfo | undefined = invoiceFrom
            ? {
                ...invoiceFrom,
                fromEmail: resolvedFromEmail || invoiceFrom.fromEmail || '',
                invoiceFormat: resolvedInvoiceFormat || invoiceFrom.invoiceFormat || 'INV-'
            }
            : (matchedFromCompany
                ? {
                    id: matchedFromCompany.id,
                    companyName: matchedFromCompany.companyName,
                    companyAddress: matchedFromCompany.companyAddress,
                    companyLogoUrl: matchedFromCompany.companyLogoUrl,
                    signatureUrl: matchedFromCompany.signatureUrl,
                    fromEmail: resolvedFromEmail,
                    invoiceFormat: resolvedInvoiceFormat || matchedFromCompany.invoiceFormat,
                    bankDetails: baseBank
                }
                : undefined);

        const rawServices = (sourceInvoice.services || []).map((service, index) => {
            const isFirstRow = index === 0;
            return {
                ...service,
                id: mode === 'copy' ? `service-${Date.now()}-${index}` : service.id,
                shift: service.shift || 'Day Shift',
                percentage: service.percentage ? service.percentage : (isFirstRow ? 100 : 120)
            };
        });

        const mappedServices = rawServices.length > 0
            ? rawServices
            : [{ id: `service-${Date.now()}`, description: '', shift: 'Day Shift', hours: 0, rate: 0, percentage: 100 }];

        if (mode === 'copy') {
            const { date: newDate, dueDate: newDueDate } = computeCopiedDates(sourceInvoice.date, sourceInvoice.dueDate);
            const { id: _id, finalAmount: _finalAmount, roundOff: _roundOff, ...restSource } = sourceInvoice;
            delete (restSource as Record<string, unknown>).createdAt;
            delete (restSource as Record<string, unknown>).updatedAt;

            setFormData({
                ...restSource,
                id: undefined,
                invoiceNumber: '',
                date: newDate,
                dueDate: newDueDate,
                company: finalCompany,
                fromEmail: resolvedFromEmail,
                services: mappedServices,
                signatureUrl: sourceInvoice.signatureUrl || invoiceFrom?.signatureUrl || matchedFromCompany?.signatureUrl || '',
                companyInfo: resolvedCompanyInfo
            });
        } else {
            setFormData({
                ...sourceInvoice,
                company: finalCompany,
                fromEmail: resolvedFromEmail,
                services: mappedServices,
                companyInfo: resolvedCompanyInfo
            });
        }

        const isJapan = sourceInvoice.country === 'japan';
        if (isJapan) {
            setShowTaxToggle(!!sourceInvoice.showConsumptionTax || (sourceInvoice.taxRate || 0) > 0);
        } else {
            setShowTaxToggle(false);
        }

        if (sourceInvoice.country && sourceInvoice.country !== country) {
            skipNextCountryResetRef.current = true;
            setCountry(sourceInvoice.country);
        }
    }, [selectedInvoice, copiedInvoice, dynamicClientCompanies, dynamicClientEmployees, dynamicSenders]);

    // Enrich missing bank fields (e.g. swiftCode, bankCode) once saved bank accounts finish loading
    useEffect(() => {
        if ((!selectedInvoice && !copiedInvoice) || availableBankAccounts.length === 0) return;
        const currentAccNum = bankDetails.accountNumber?.trim();
        if (!currentAccNum) return;

        const matchingAccount = availableBankAccounts.find(
            acc => acc.accountNumber?.trim() === currentAccNum
        );
        if (!matchingAccount) return;

        const needsEnrichment =
            (!bankDetails.swiftCode && matchingAccount.swiftCode) ||
            (!bankDetails.bankCode && matchingAccount.bankCode) ||
            (!bankDetails.ifscCode && matchingAccount.ifscCode) ||
            (!bankDetails.branchCode && matchingAccount.branchCode) ||
            (!bankDetails.branchName && matchingAccount.branchName) ||
            (!bankDetails.accountType && matchingAccount.accountType);

        if (needsEnrichment) {
            setBankDetails(prev => ({
                ...prev,
                bankName: prev.bankName || matchingAccount.bankName || '',
                accountHolderName: prev.accountHolderName || matchingAccount.accountHolderName || '',
                ifscCode: prev.ifscCode || matchingAccount.ifscCode || '',
                swiftCode: prev.swiftCode || matchingAccount.swiftCode || '',
                bankCode: prev.bankCode || matchingAccount.bankCode || '',
                branchName: prev.branchName || matchingAccount.branchName || '',
                branchCode: prev.branchCode || matchingAccount.branchCode || '',
                accountType: prev.accountType || matchingAccount.accountType || ''
            }));
        }
        if (!selectedBankAccountId && matchingAccount.id) {
            setSelectedBankAccountId(matchingAccount.id);
        }
    }, [availableBankAccounts, selectedInvoice, copiedInvoice, bankDetails.accountNumber]);


    useEffect(() => {
        if (prevCountryRef.current === country) {
            return;
        }
        prevCountryRef.current = country;

        if (skipNextCountryResetRef.current) {
            skipNextCountryResetRef.current = false;
            return;
        }

        if (!selectedInvoice) {
            setFormData(prev => {
                const isJapan = country === 'japan';
                return {
                    ...prev,
                    country: country,
                    showConsumptionTax: isJapan ? true : false,
                    taxRate: isJapan ? 10 : 18,
                    cgstRate: isJapan ? 0 : 9,
                    sgstRate: isJapan ? 0 : 9
                };
            });
        } else {
            setFormData(prev => ({
                ...prev,
                country: country
            }));
        }
        if (country === 'japan') {
            setShowTaxToggle(true);
        } else {
            setShowTaxToggle(false);
        }
    }, [country, selectedInvoice]);

    useEffect(() => {
        const fetchNextNumber = () => {
            const currentPrefix = formData.companyInfo?.invoiceFormat || 'INV-';
            const currentCompanyName = formData.companyInfo?.companyName;

            // Logic for Edit Mode: If we are back to the original sender, restore original number
            if (selectedInvoice && currentCompanyName === selectedInvoice.companyInfo?.companyName) {
                if (formData.invoiceNumber !== selectedInvoice.invoiceNumber) {
                    setFormData(prev => ({ ...prev, invoiceNumber: selectedInvoice.invoiceNumber }));
                }
                return;
            }

            // Otherwise (Create / Copy mode or changed sender in Edit mode), calculate next sequence
            const escapedPrefix = currentPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(`^${escapedPrefix}\\d+$`);
            const relevantInvoices = invoices.filter(inv =>
                inv.invoiceNumber && regex.test(inv.invoiceNumber)
            );

            let nextNum = 1;
            if (relevantInvoices.length > 0) {
                const numbers = relevantInvoices.map(inv => {
                    const match = inv.invoiceNumber.match(/\d+$/);
                    return match ? parseInt(match[0], 10) : 0;
                });
                nextNum = Math.max(...numbers) + 1;
            }
            const finalNum = `${currentPrefix}${nextNum}`;
            
            // Only update if it's different to avoid loops
            if (formData.invoiceNumber !== finalNum) {
                setFormData(prev => ({ ...prev, invoiceNumber: finalNum }));
            }
        };
        fetchNextNumber();
    }, [selectedInvoice, invoices, formData.companyInfo?.invoiceFormat, formData.companyInfo?.companyName]);

    const handleFromCompanyChange = (companyId: string) => {
        setSelectedBankAccountId('');
        setErrors(prev => {
            const { fromCompany, fromCompanyAddress, ...rest } = prev;
            return rest;
        });
        if (companyId === 'other') {
            setIsOtherFrom(true);
            setSelectedFromId('other');
            setFormData(prev => ({
                ...prev,
                company: '',
                fromEmail: '',
                companyInfo: {
                    ...prev.companyInfo,
                    companyName: '',
                    companyAddress: '',
                    companyLogoUrl: '',
                    invoiceFormat: 'INV-',
                    bankDetails: {
                        bankName: '',
                        accountNumber: '',
                        accountHolderName: '',
                        ifscCode: '',
                        swiftCode: '',
                        bankCode: '',
                        branchName: '',
                        branchCode: '',
                        accountType: ''
                    }
                }
            }));
            return;
        }

        const dynamicCompany = dynamicSenders.find(c => `dynamic-from-${c.companyName}` === companyId);
        if (dynamicCompany) {
            setCustomLogoFile(null);
            setCustomSignatureFile(null);
            setIsOtherFrom(false);
            setSelectedFromId(companyId);
            const dynamicPrefix = generateDynamicPrefix(dynamicCompany.companyName);
            setBankDetails({ ...dynamicCompany.bankDetails });
            const isIndia = !!dynamicCompany.bankDetails.ifscCode;
            setCountry(isIndia ? 'india' : 'japan');
            setFormData(prev => ({
                ...prev,
                company: dynamicCompany.companyName,
                fromEmail: dynamicCompany.fromEmail || '',
                country: isIndia ? 'india' : 'japan',
                taxRate: isIndia ? 18 : 10,
                cgstRate: isIndia ? 9 : 0,
                sgstRate: isIndia ? 9 : 0,
                signatureUrl: dynamicCompany.signatureUrl, // Autofill signature
                companyInfo: {
                    ...dynamicCompany,
                    invoiceFormat: dynamicPrefix
                }
            }));
            return;
        }

        setIsOtherFrom(false);
        setSelectedFromId(companyId);
        setCustomLogoFile(null);
        setCustomSignatureFile(null);
        const company = FROM_COMPANIES.find(c => c.id === companyId);
        if (company) {
            const isJapan = company.currency === 'JPY';
            if (isJapan) {
                setCountry('japan');
                setShowTaxToggle(true); // Default to true for Japan as per testing feedback
            } else {
                setCountry('india');
            }
            setBankDetails({ ...company.bankDetails });
            setFormData(prev => {
                return {
                    ...prev,
                    company: company.companyName,
                    fromEmail: (company as DummyCompany).fromEmail || '',
                    country: isJapan ? 'japan' : 'india',
                    taxRate: isJapan ? 10 : 18,
                    cgstRate: isJapan ? 0 : 9,
                    sgstRate: isJapan ? 0 : 9,
                    signatureUrl: company.signatureUrl, // Autofill signature
                    companyInfo: {
                        id: company.id,
                        companyName: company.companyName,
                        companyAddress: company.companyAddress,
                        companyLogoUrl: company.companyLogoUrl,
                        signatureUrl: company.signatureUrl, // Include in snapshot
                        invoiceFormat: company.invoiceFormat,
                        bankDetails: company.bankDetails
                    }
                };
            });
        }
    };

    const handleDeleteSender = (id: string) => {
        hideSender(id);
        setHiddenSenderIds(prev => [...prev, id]);
        if (selectedFromId === id) {
            setSelectedFromId('');
            setIsOtherFrom(false);
            setFormData(prev => ({ ...prev, company: '', companyInfo: undefined }));
        }
    };

    const handleDeleteClient = (id: string) => {
        hideClient(id);
        setHiddenClientIds(prev => [...prev, id]);
        if (selectedToId === id) {
            setSelectedToId('');
            setIsOtherTo(false);
            setFormData(prev => ({
                ...prev,
                employeeName: '',
                employeeEmail: '',
                employeeAddress: '',
                employeeMobile: ''
            }));
        }
    };

    const handleToClientChange = (clientId: string) => {
        setSelectedBankAccountId('');
        setErrors(prev => {
            const { toClient, employeeName, employeeEmail, employeeAddress, employeeMobile, ...rest } = prev;
            return rest;
        });
        if (clientId === 'other') {
            setIsOtherTo(true);
            setSelectedToId('other');
            setFormData(prev => ({
                ...prev,
                employeeName: '',
                employeeEmail: '',
                employeeAddress: '',
                employeeMobile: '',
            }));
            if (clientType === 'employee') {
                setBankDetails({
                    bankName: '',
                    accountNumber: '',
                    accountHolderName: '',
                    ifscCode: '',
                    swiftCode: '',
                    branchName: '',
                    branchCode: '',
                    accountType: ''
                });
            }
            if (clientType === 'employee') {
                setCountry('japan');
                setShowTaxToggle(true);
                setFormData(prev => ({ ...prev, taxRate: 10 }));
            }
            return;
        }

        const dynamicClient = dynamicClientCompanies.find(c => c.id === clientId) ||
            dynamicClientEmployees.find(c => c.id === clientId);

        if (dynamicClient) {
            setIsOtherTo(false);
            setSelectedToId(clientId);
            setFormData(prev => ({
                ...prev,
                employeeName: dynamicClient.companyName,
                employeeEmail: dynamicClient.email,
                employeeAddress: dynamicClient.address,
                employeeMobile: dynamicClient.phone,
                country: dynamicClient.country || prev.country,
                clientType: clientType
            }));
            if (dynamicClient.bankDetails) {
                setBankDetails({ ...dynamicClient.bankDetails });
            }
            return;
        }

        setIsOtherTo(false);
        setSelectedToId(clientId);
        let client = TO_COMPANIES.find(c => c.id === clientId);
        if (!client) client = TO_EMPLOYEES.find(c => c.id === clientId);

        if (client) {
            setFormData(prev => ({
                ...prev,
                employeeName: client!.companyName,
                employeeEmail: client!.email,
                employeeAddress: client!.address,
                employeeMobile: client!.phone,
                country: client!.country === 'japan' ? 'japan' : prev.country,
                clientType: clientType
            }));
            if (client.bankDetails) setBankDetails({ ...client.bankDetails });
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        let processedValue = value;
        if (name === 'employeeMobile') {
            // Allow numbers, +, -, spaces, and parentheses up to 25 characters
            processedValue = value.replace(/[^0-9+\-\s()]/g, '').slice(0, 25);
        } else if (name === 'poNumber') {
            processedValue = value.slice(0, 50);
        } else if (name === 'employeeAddress') {
            processedValue = value.slice(0, 500);
        } else if (name === 'fromEmail' || name === 'employeeEmail') {
            processedValue = value.slice(0, 254);
        }
        setFormData(prev => {
            const newData: Partial<Invoice> = { ...prev, [name]: processedValue as any };
            if (name === 'date') {
                const parts = processedValue.split('-');
                if (parts.length === 3) {
                    const newDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
                    if (!isNaN(newDate.getTime())) {
                        newDate.setDate(newDate.getDate() + 45);
                        const year = newDate.getFullYear();
                        const month = String(newDate.getMonth() + 1).padStart(2, '0');
                        const day = String(newDate.getDate()).padStart(2, '0');
                        newData.dueDate = `${year}-${month}-${day}`;
                    }
                }
            }
            return newData;
        });

        // Auto-calculate tax if country is Japan and toggle is on
        if (name === 'taxRate' && country === 'japan' && showTaxToggle) {
            const taxVal = parseFloat(value);
            if (!isNaN(taxVal)) {
                processedValue = Math.min(10, Math.max(0, taxVal)).toString();
            }
        } else if ((name === 'cgstRate' || name === 'sgstRate') && country === 'india') {
            const taxVal = parseFloat(value);
            if (!isNaN(taxVal)) {
                processedValue = Math.min(9, Math.max(0, taxVal)).toString();
            }
        }

        // Real-time validation for employeeName (Client Company or Employee)
        if (name === 'employeeName') {
            if (clientType === 'company') {
                if (processedValue && !validateCompanyName(processedValue)) {
                    setErrors(prev => ({ ...prev, employeeName: COMPANY_NAME_VALIDATION_ERROR }));
                    return;
                }
            } else if (clientType === 'employee') {
                if (processedValue && !validateEmployeeName(processedValue)) {
                    setErrors(prev => ({ ...prev, employeeName: EMPLOYEE_NAME_VALIDATION_ERROR }));
                    return;
                }
            }
        }

        // Real-time validation update
        if (errors[name]) {
            let stillHasError = false;
            let errorMsg = errors[name];

            if (name === 'employeeEmail' || name === 'fromEmail') {
                if (processedValue.trim() === '') {
                    stillHasError = true;
                    errorMsg = "Field is required";
                } else {
                    stillHasError = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(processedValue);
                    errorMsg = "Invalid email format";
                }
            } else if (name === 'employeeName') {
                if (clientType === 'company') {
                    stillHasError = !validateCompanyName(processedValue);
                    errorMsg = COMPANY_NAME_VALIDATION_ERROR;
                } else {
                    stillHasError = !validateEmployeeName(processedValue);
                    errorMsg = EMPLOYEE_NAME_VALIDATION_ERROR;
                }
            } else if (!processedValue.trim()) {
                stillHasError = true;
                errorMsg = name === 'employeeMobile' ? "This field is mandatory" : "Field is required";
            }

            if (stillHasError) {
                setErrors(prev => ({ ...prev, [name]: errorMsg }));
            } else {
                setErrors(prev => {
                    const newErrors = { ...prev };
                    delete newErrors[name];
                    return newErrors;
                });
            }
        }
    };

    const addService = () => {
        setFormData(prev => ({
            ...prev,
            services: [
                ...(prev.services || []),
                { 
                    id: `service-${Date.now()}`, 
                    description: '', 
                    shift: 'Day Shift', 
                    hours: 0, 
                    rate: 0, 
                    percentage: 100 
                }
            ]
        }));
    };

    const handleServiceChange = (index: number, field: keyof ServiceItem, value: any) => {
        const updatedServices = [...(formData.services || [])];
        let processedValue = value;
        if (field === 'description' && typeof value === 'string') {
            processedValue = value.slice(0, 500);
            if (!processedValue.trim()) {
                setErrors(prev => ({ ...prev, [`service-${index}-description`]: 'Description required' }));
            } else {
                setErrors(prev => {
                    const next = { ...prev };
                    delete next[`service-${index}-description`];
                    return next;
                });
            }
        }
        if (field === 'hours') {
            const num = typeof value === 'number' ? value : parseFloat(value);
            if (!isNaN(num)) {
                processedValue = Math.max(0, Math.round(num * 100) / 100);
                if (num > 100000) {
                    setErrors(prev => ({ ...prev, [`service-${index}-hours`]: 'Hours cannot exceed 100,000' }));
                } else if (num <= 0 && value !== '') {
                    setErrors(prev => ({ ...prev, [`service-${index}-hours`]: 'Hours > 0' }));
                } else {
                    setErrors(prev => {
                        const next = { ...prev };
                        delete next[`service-${index}-hours`];
                        return next;
                    });
                }
            } else {
                processedValue = 0;
            }
        }
        if (field === 'rate') {
            const num = typeof value === 'number' ? value : parseFloat(value);
            if (!isNaN(num)) {
                processedValue = Math.max(0, Math.round(num * 100) / 100);
                if (num > 100000000) {
                    setErrors(prev => ({ ...prev, [`service-${index}-rate`]: 'Rate cannot exceed 100,000,000' }));
                } else if (num <= 0 && value !== '') {
                    setErrors(prev => ({ ...prev, [`service-${index}-rate`]: 'Rate > 0' }));
                } else {
                    setErrors(prev => {
                        const next = { ...prev };
                        delete next[`service-${index}-rate`];
                        return next;
                    });
                }
            } else {
                processedValue = 0;
            }
        }
        
        let targetService = { ...updatedServices[index], [field]: processedValue };

        // Auto-population logic for Percentage and Rate when shift changes
        if (field === 'shift') {
            if (index === 0) {
                targetService.percentage = 100;
            } else {
                const isDay = targetService.shift === 'Day Shift';
                targetService.percentage = isDay ? 120 : 125;
            }
            
            // Auto-calculate Rate based on Base Rate (index 0 rate)
            const baseRate = updatedServices[0]?.rate || 0;
            if (index > 0) {
                targetService.rate = Math.round((baseRate * ((targetService.percentage || 100) / 100)) * 100) / 100;
            }
        }
        
        // If percentage is manually changed, update its rate
        if (field === 'percentage' && index > 0) {
            const baseRate = updatedServices[0]?.rate || 0;
            targetService.rate = Math.round((baseRate * ((targetService.percentage || 100) / 100)) * 100) / 100;
        }

        updatedServices[index] = targetService;

        // If Base Rate (index 0 rate) changes, update other rows' rates based on their percentage
        if (index === 0 && field === 'rate') {
            for (let i = 1; i < updatedServices.length; i++) {
                updatedServices[i].rate = Math.round((processedValue * ((updatedServices[i].percentage || 100) / 100)) * 100) / 100;
            }
        }

        setFormData(prev => ({ ...prev, services: updatedServices }));
    };

    const removeService = (index: number) => {
        setFormData(prev => {
            const services = [...(prev.services || [])];
            services.splice(index, 1);
            return { ...prev, services };
        });
    };

    const validate = (): boolean => {
        const newErrors: Record<string, string> = {};


        if (!selectedFromId && !selectedInvoice) newErrors.fromCompany = "Please select a sender company";
        if (!formData.date) {
            newErrors.date = 'Invoice Date is required';
        }
        if (!formData.dueDate) {
            newErrors.dueDate = 'Due Date is required';
        } else if (formData.date && formData.dueDate < formData.date) {
            newErrors.dueDate = 'Due date cannot be earlier than invoice date';
        }

        if (formData.poNumber && formData.poNumber.trim().length > 50) {
            newErrors.poNumber = 'PO Number cannot exceed 50 characters';
        }

        const fromEmailError = validateEmail(formData.fromEmail);
        if (fromEmailError) {
            newErrors.fromEmail = fromEmailError;
        }

        // Validate manual company name entry if "Other" or dynamic sender is selected
        const isOtherOrDynamicFrom = isOtherFrom || (selectedFromId && selectedFromId.startsWith('dynamic-from-'));
        if (isOtherOrDynamicFrom) {
            if (!formData.company?.trim()) {
                newErrors.fromCompany = 'Sender Company is required';
            } else if (!validateCompanyName(formData.company)) {
                newErrors.fromCompany = COMPANY_NAME_VALIDATION_ERROR;
            }
        } else if (!selectedFromId && !selectedInvoice) {
            newErrors.fromCompany = 'Sender Company is required';
        }

        // Validate sender company address if entered
        if (formData.companyInfo?.companyAddress && formData.companyInfo.companyAddress.trim().length > 0) {
            if (formData.companyInfo.companyAddress.length > 500) {
                newErrors.fromCompanyAddress = 'Company address cannot exceed 500 characters';
            } else if (!/[\p{L}\p{N}]/u.test(formData.companyInfo.companyAddress)) {
                newErrors.fromCompanyAddress = 'Company address must contain valid letters or numbers, and cannot consist solely of special characters';
            }
        }

        if (!selectedToId && !isOtherTo) {
            newErrors.toClient = "Please select a client";
        }

        if (!formData.employeeName?.trim()) {
            newErrors.employeeName = clientType === 'company' ? "Company Name is required" : "Employee Name is required";
        } else {
            if (clientType === 'company' && !validateCompanyName(formData.employeeName)) {
                newErrors.employeeName = COMPANY_NAME_VALIDATION_ERROR;
            } else if (clientType === 'employee' && !validateEmployeeName(formData.employeeName)) {
                newErrors.employeeName = EMPLOYEE_NAME_VALIDATION_ERROR;
            }
        }

        if (!formData.employeeEmail?.trim()) {
            newErrors.employeeEmail = "Email is required";
        } else {
            const employeeEmailError = validateEmail(formData.employeeEmail);
            if (employeeEmailError) {
                newErrors.employeeEmail = employeeEmailError;
            }
        }

        const addressError = validateAddress(formData.employeeAddress);
        if (addressError) {
            newErrors.employeeAddress = addressError;
        }

        const phoneError = validatePhoneNumber(formData.employeeMobile, country);
        if (phoneError) {
            newErrors.employeeMobile = phoneError;
        }

        if (!formData.services || formData.services.length === 0) {
            newErrors.services = 'At least one service is required';
        } else {
            formData.services.forEach((service, index) => {
                if (!service.description?.trim()) {
                    newErrors[`service-${index}-description`] = 'Description required';
                } else if (service.description.trim().length > 500) {
                    newErrors[`service-${index}-description`] = 'Description cannot exceed 500 characters';
                }
                if (service.hours <= 0) {
                    newErrors[`service-${index}-hours`] = 'Hours > 0';
                } else if (service.hours > 100000) {
                    newErrors[`service-${index}-hours`] = 'Hours cannot exceed 100,000';
                }
                if (service.rate <= 0) {
                    newErrors[`service-${index}-rate`] = 'Rate > 0';
                } else if (service.rate > 100000000) {
                    newErrors[`service-${index}-rate`] = 'Rate cannot exceed 100,000,000';
                }
            });
        }

        if (!bankDetails.bankName?.trim()) {
            newErrors.bankName = 'Bank name is required';
        } else if (bankDetails.bankName.trim().length > 100) {
            newErrors.bankName = 'Bank name cannot exceed 100 characters';
        } else if (!validateBankOrBranchName(bankDetails.bankName)) {
            newErrors.bankName = 'Bank name should not contain special characters';
        }

        if (!bankDetails.accountNumber?.trim()) {
            newErrors.accountNumber = 'Account number is required';
        } else if (/[^\d]/.test(bankDetails.accountNumber.trim())) {
            newErrors.accountNumber = 'Account number must contain only numeric digits';
        } else if (country === 'international' && bankDetails.accountNumber.trim().length > 20) {
            newErrors.accountNumber = 'Account number cannot exceed 20 digits';
        } else if (country === 'india' && bankDetails.accountNumber.trim().length > 18) {
            newErrors.accountNumber = 'Account number cannot exceed 18 digits';
        } else if (bankDetails.accountNumber.trim().length > 50) {
            newErrors.accountNumber = 'Account number cannot exceed 50 characters';
        }

        if (!bankDetails.accountHolderName?.trim()) {
            newErrors.accountHolderName = 'Account holder name is required';
        } else if (bankDetails.accountHolderName.trim().length > 100) {
            newErrors.accountHolderName = 'Account holder name cannot exceed 100 characters';
        }

        if (!bankDetails.branchName?.trim()) {
            newErrors.branchName = 'Branch name is required';
        } else if (bankDetails.branchName.trim().length > 100) {
            newErrors.branchName = 'Branch name cannot exceed 100 characters';
        } else if (!validateBankOrBranchName(bankDetails.branchName)) {
            newErrors.branchName = 'Branch name should not contain special characters';
        }
        
        // Branch/Bank code validation for Japan / International
        if (country === 'japan') {
            if (!bankDetails.branchCode?.trim()) {
                newErrors.branchCode = 'Branch code is required';
            } else if (bankDetails.branchCode.length !== 3) {
                newErrors.branchCode = 'Branch code must be 3 digits for Japan';
            }

            if (!bankDetails.bankCode?.trim()) {
                newErrors.bankCode = 'Bank code is required';
            } else if (bankDetails.bankCode.length !== 4) {
                newErrors.bankCode = 'Bank code must be 4 digits for Japan';
            }

            if (bankDetails.swiftCode?.trim()) {
                const swiftErr = validateSwiftCode(bankDetails.swiftCode, false);
                if (swiftErr) newErrors.swiftCode = swiftErr;
            }
        } else if (country === 'international') {
            const swiftErr = validateSwiftCode(bankDetails.swiftCode, true);
            if (swiftErr) newErrors.swiftCode = swiftErr;

            if (!bankDetails.bankCode?.trim()) {
                newErrors.bankCode = 'Bank code is required';
            } else if (bankDetails.bankCode.trim().length > 20) {
                newErrors.bankCode = 'Bank code cannot exceed 20 characters';
            }

            if (!bankDetails.branchCode?.trim()) {
                newErrors.branchCode = 'Branch code is required';
            } else if (bankDetails.branchCode.trim().length > 20) {
                newErrors.branchCode = 'Branch code cannot exceed 20 characters';
            }
        } else {
            if (!bankDetails.ifscCode?.trim()) {
                newErrors.ifscCode = 'IFSC code is required';
            } else if (bankDetails.ifscCode.trim().length !== 11) {
                newErrors.ifscCode = 'IFSC code must be exactly 11 characters';
            } else if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankDetails.ifscCode.trim())) {
                newErrors.ifscCode = 'Invalid IFSC code format (e.g., SBIN0001234)';
            }
        }

        if (!bankDetails.accountType) {
            newErrors.accountType = 'Account type is required';
        }

        setErrors(newErrors);
        
        if (Object.keys(newErrors).length > 0) {
            console.log('Validation failed with errors:', newErrors);
        }

        // Auto-focus the first error field
        try {
            if (Object.keys(newErrors).length > 0) {
                const firstErrorField = Object.keys(newErrors)[0];
                // Small delay to ensure state update has triggered any conditional rendering
                setTimeout(() => {
                    const element = document.getElementsByName(firstErrorField)[0] as HTMLElement || 
                                   document.querySelector(`[name="${firstErrorField}"]`) as HTMLElement ||
                                   document.querySelector(`input[name="${firstErrorField}"]`) as HTMLElement ||
                                   document.querySelector(`textarea[name="${firstErrorField}"]`) as HTMLElement;
                    if (element) {
                        element.focus();
                        element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        // Visual ping
                        element.classList.add('ring-4', 'ring-red-500/50');
                        setTimeout(() => element.classList.remove('ring-4', 'ring-red-500/50'), 1000);
                    }
                }, 100);
            }
        } catch (focusError) {
            console.error("Error focusing field:", focusError);
        }

        return Object.keys(newErrors).length === 0;
    };

    const fileToBase64 = (file: File): Promise<string> => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = (error) => reject(error);
        });
    };


    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();

        if (isSaving) {
            alert("invoice is getting created,please wait.");
            return;
        }

        if (!validate()) {
            // No alert here, focus logic in validate() handles it better
            return;
        }

        setIsSaving(true);

        let finalLogoUrl = formData.companyInfo?.companyLogoUrl || '';
        let finalSignatureUrl = formData.signatureUrl || '';

        try {
            if (customLogoFile) {
                finalLogoUrl = await fileToBase64(customLogoFile);
            }
            if (customSignatureFile) {
                finalSignatureUrl = await fileToBase64(customSignatureFile);
            }
        } catch (err) {
            console.error("Failed to convert image files", err);
            alert("Failed to process image files. Please try again.");
            setIsSaving(false);
            return;
        }

        const invoiceDate = new Date(formData.date || new Date().toISOString().split('T')[0]);
        const dueDateStr = formData.dueDate || (() => {
            const d = new Date(invoiceDate);
            d.setDate(d.getDate() + 45);
            return d.toISOString().split('T')[0];
        })();

        // Calculate Round Off and Final Amount
        const subTotal = (formData.services || []).reduce((sum, s) => {
            const lineTotal = Math.round((s.hours * s.rate) * 100) / 100;
            return sum + lineTotal;
        }, 0);

        let taxAmount = 0;
        if (country === 'india') {
            const cgst = Math.round((subTotal * (formData.cgstRate || 0) / 100) * 100) / 100;
            const sgst = Math.round((subTotal * (formData.sgstRate || 0) / 100) * 100) / 100;
            taxAmount = cgst + sgst;
        } else if (country === 'japan' && (formData.showConsumptionTax || showTaxToggle)) { // Check both state and toggle
            taxAmount = Math.round((subTotal * ((formData.taxRate || 0) / 100)) * 100) / 100;
        }

        const totalBeforeRound = subTotal + taxAmount;
        const finalAmount = Math.round(totalBeforeRound);
        const roundOff = parseFloat((finalAmount - totalBeforeRound).toFixed(2));

        const invoice: Invoice = {
            ...formData as Invoice,
            employeeEmail: formData.employeeEmail?.trim() || undefined,
            id: selectedInvoice?.id || `invoice-${Date.now()}`,
            invoiceNumber: formData.invoiceNumber || 'INV-DRAFT',
            dueDate: dueDateStr,
            userId: user?.id, // CRITICAL: Pass userId for backend isolation
            country: country, // Force sync with global context to ensure Preview matches Toggle
            showConsumptionTax: country === 'japan' ? showTaxToggle : false,
            roundOff: roundOff,
            finalAmount: finalAmount,
            signatureUrl: finalSignatureUrl,
            clientType: clientType,
            companyInfo: formData.companyInfo ? {
                ...formData.companyInfo,
                fromEmail: formData.fromEmail?.trim() || formData.companyInfo.fromEmail || '',
                companyAddress: formData.companyInfo.companyAddress ? formData.companyInfo.companyAddress.slice(0, 500) : '',
                companyLogoUrl: finalLogoUrl,
                signatureUrl: finalSignatureUrl,
                bankDetails: bankDetails // Ensure the latest (possibly edited) bank details are used
            } : undefined
        };

        setPreviewInvoice(invoice);
        setPreviewError(null);
        setShowPreview(true);
        setIsSaving(false); // RE-ENABLE button for the preview modal confirm step
    };

    const handleConfirmSave = async () => {
        if (!previewInvoice) return;

        setIsSaving(true);
        setPreviewError(null);
        // Do NOT call setShowPreview(false) here, let the user see the "Saving..." state on the confirm button

        try {
            await onSave(previewInvoice);

            // Successfully saved!
            setShowPreview(false); // NOW close it

            // Reset Form Data after successful save (as requested)
            if (!selectedInvoice) {
                localStorage.removeItem('dashboard_autosave');
                localStorage.removeItem('draftInvoice');
                lastHydratedModeKeyRef.current = 'new';
                if (clearCopiedInvoice) clearCopiedInvoice();
                setFormData(getInitialFormData(country));
                // Reset specialized states
                setSelectedToId('');
                setIsOtherTo(false);
                setSelectedFromId('');
                setIsOtherFrom(false);
                setClientType('company');
                setBankDetails({
                    bankName: '',
                    accountNumber: '',
                    accountHolderName: '',
                    ifscCode: '',
                    branchName: '',
                    accountType: ''
                });
                setShowTaxToggle(false);

                // Re-default From Company
                if (FROM_COMPANIES.length > 0) {
                    handleFromCompanyChange(FROM_COMPANIES[0].id);
                }
            } else {
                // If editing, clear selection to go back to "New" mode
                clearSelection();
            }
            setPreviewInvoice(null);
            setIsSaving(false);
        } catch (error: any) {
            setIsSaving(false);
            console.error("Save error:", error);
            const msg = error instanceof Error ? error.message : (typeof error === 'string' ? error : 'Unable to save invoice, please try again.');
            setPreviewError(msg);
        }
    };

    // Calculation Logic
    const subTotal = (formData.services || []).reduce((sum, s) => sum + Math.round((s.hours * s.rate) * 100) / 100, 0);
    const taxCalculation = calculateTax(
        subTotal,
        formData.taxRate || 0,
        country,
        formData.cgstRate,
        formData.sgstRate
    );
    const grandTotal = taxCalculation.grandTotal;

    const inputClasses = (hasError: boolean) => {
        const base = "block w-full rounded-xl py-3 px-4 shadow-sm transition-all outline-none";
        if (hasError) {
            return `${base} border-2 border-red-500 bg-red-50 text-red-900 placeholder-red-300`;
        }
        return `${base} border border-gray-200 bg-gray-50 focus:bg-white focus:border-blue-500 text-gray-900`;
    };
    const labelClasses = "block text-sm font-medium leading-6 text-gray-900 mb-1";

    return (
        <form onSubmit={handleSubmit} noValidate className="space-y-8">
            
            {draftRestored && (
                <div className="bg-blue-50 border border-blue-200 text-blue-800 px-4 py-3 rounded-lg flex items-center justify-between mb-4 shadow-sm animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center">
                        <svg className="w-5 h-5 mr-3 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path>
                        </svg>
                        <p className="text-sm font-medium">Your unsaved draft from the expired session has been restored successfully.</p>
                    </div>
                    <button type="button" onClick={() => setDraftRestored(false)} className="text-blue-500 hover:text-blue-700 focus:outline-none">
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12"></path>
                        </svg>
                    </button>
                </div>
            )}

            {copiedInvoice && !selectedInvoice && (
                <div className="bg-indigo-50 border border-indigo-200 text-indigo-900 px-4 py-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-2">
                    <div className="flex items-center gap-3">
                        <svg className="w-5 h-5 shrink-0 text-indigo-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                        </svg>
                        <p className="text-sm font-medium">
                            Copied details from <span className="font-bold">{copiedInvoice.invoiceNumber}</span>. Invoice number and dates have been updated for the new invoice.
                        </p>
                    </div>
                    {clearCopiedInvoice && (
                        <button
                            type="button"
                            onClick={clearCopiedInvoice}
                            className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 px-3 py-1.5 rounded-lg shadow-sm whitespace-nowrap self-start sm:self-auto transition-colors"
                        >
                            Clear &amp; Start Fresh
                        </button>
                    )}
                </div>
            )}

            {/* 0. Invoice Meta (Date, Number) - Moved to Top */}
            <div className="bg-white rounded-3xl border border-gray-100 p-6 grid grid-cols-1 md:grid-cols-4 gap-6 relative z-40">
                <div>
                    <label className={labelClasses}>Invoice Number</label>
                    <input type="text" value={formData.invoiceNumber || ''} readOnly className={`${inputClasses(false)} bg-gray-100 text-gray-500`} />
                </div>
                <div>
                    <label className={labelClasses}>PO Number <span className="text-gray-400 font-normal text-xs">(Optional)</span></label>
                    <input type="text" name="poNumber" maxLength={50} value={formData.poNumber || ''} onChange={handleChange} className={inputClasses(!!errors.poNumber)} placeholder="Enter PO number" />
                    {errors.poNumber && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.poNumber}</p>}
                </div>
                <div>
                    <label className={labelClasses}>Date</label>
                    <CustomDatePicker
                        name="date"
                        value={formData.date || ''}
                        onChange={handleChange}
                        hasError={!!errors.date}
                    />
                    {errors.date && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.date}</p>}
                </div>
                <div>
                    <label className={labelClasses}>Due Date</label>
                    <CustomDatePicker
                        name="dueDate"
                        value={formData.dueDate || ''}
                        onChange={handleChange}
                        minDate={formData.date || undefined}
                        hasError={!!errors.dueDate}
                    />
                    {errors.dueDate && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.dueDate}</p>}
                </div>
            </div>

            {/* 1. Header & Configuration */}
            <div className="bg-white/80 backdrop-blur-xl rounded-3xl shadow-sm border border-gray-100 relative z-30">
                <div className="px-8 py-5 border-b border-gray-100 flex items-center gap-3">
                    <div className="h-8 w-1 bg-gradient-to-b from-blue-500 to-indigo-600 rounded-full"></div>
                    <h3 className="text-lg font-bold text-gray-900">Invoice Configuration</h3>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-12 items-start">
                    {/* FROM Dropdown */}
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <label className={labelClasses}>From (Sender Company) <span className="text-red-500">*</span></label>
                        </div>
                        <CustomDropdown
                            name="fromCompany"
                            hasError={!!errors.fromCompany}
                            value={selectedFromId}
                            onChange={handleFromCompanyChange}
                            onDelete={handleDeleteSender}
                            placeholder="Select Company..."
                            className={inputClasses(!!errors.fromCompany)}
                            options={[
                                ...visibleFromCompanies.map(c => ({
                                    id: c.id,
                                    label: `${c.companyName} (${c.currency})`,
                                    group: ''
                                })),
                                ...visibleDynamicSenders.map(c => ({
                                    id: `dynamic-from-${c.companyName}`,
                                    label: c.companyName,
                                    group: ''
                                })),
                                { id: 'other', label: 'Others...', group: '' }
                            ]}
                            canDeleteIds={[
                                ...visibleFromCompanies.map(c => c.id),
                                ...visibleDynamicSenders.map(c => `dynamic-from-${c.companyName}`)
                            ]}
                        />

                        {/* Manual entry / Logo & Signature for FROM */}
                        {selectedFromId && (
                            <div className="mt-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                {(isOtherFrom || (selectedFromId && selectedFromId.startsWith('dynamic-from-'))) && (
                                    <>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-500 mb-1">Company Name <span className="text-red-500">*</span></label>
                                            <input
                                                type="text"
                                                placeholder="Enter company name (max 100 characters)"
                                                maxLength={100}
                                                className={inputClasses(!!errors.fromCompany)}
                                                value={formData.company}
                                                onChange={(e) => {
                                                    const val = e.target.value.slice(0, 100);
                                                    const dynamicPrefix = generateDynamicPrefix(val);
                                                    if (val && !validateCompanyName(val)) {
                                                        setErrors(prev => ({ ...prev, fromCompany: COMPANY_NAME_VALIDATION_ERROR }));
                                                    } else {
                                                        setErrors(prev => {
                                                            const { fromCompany, ...rest } = prev;
                                                            return rest;
                                                        });
                                                    }
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        company: val,
                                                        companyInfo: {
                                                            ...prev.companyInfo!,
                                                            companyName: val,
                                                            invoiceFormat: dynamicPrefix
                                                        }
                                                    }));
                                                }}
                                            />
                                            {errors.fromCompany && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.fromCompany}</p>}
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-gray-500 mb-1">Company Address</label>
                                            <textarea
                                                name="fromCompanyAddress"
                                                placeholder="Enter company address (max 500 characters)"
                                                maxLength={500}
                                                className={inputClasses(!!errors.fromCompanyAddress)}
                                                rows={2}
                                                value={formData.companyInfo?.companyAddress || ''}
                                                onChange={(e) => {
                                                    const rawVal = e.target.value;
                                                    const val = rawVal.slice(0, 500);
                                                    if (rawVal.length > 500) {
                                                        setErrors(prev => ({ ...prev, fromCompanyAddress: 'Company address cannot exceed 500 characters' }));
                                                    } else {
                                                        setErrors(prev => {
                                                            const { fromCompanyAddress, ...rest } = prev;
                                                            return rest;
                                                        });
                                                    }
                                                    setFormData(prev => ({
                                                        ...prev,
                                                        companyInfo: {
                                                            ...prev.companyInfo!,
                                                            companyAddress: val
                                                        }
                                                    }));
                                                }}
                                            />
                                            {errors.fromCompanyAddress && (
                                                <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.fromCompanyAddress}</p>
                                            )}
                                        </div>
                                    </>
                                )}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <ImageUpload
                                        value={customLogoFile}
                                        onChange={(file) => {
                                            setCustomLogoFile(file);
                                        }}
                                        onRemoveExisting={() => {
                                            setFormData(prev => ({
                                                ...prev,
                                                companyInfo: prev.companyInfo ? {
                                                    ...prev.companyInfo,
                                                    companyLogoUrl: ''
                                                } : prev.companyInfo
                                            }));
                                        }}
                                        label="Company Logo"
                                        existingImageUrl={formData.companyInfo?.companyLogoUrl}
                                    />
                                    <ImageUpload
                                        value={customSignatureFile}
                                        onChange={setCustomSignatureFile}
                                        onRemoveExisting={() => {
                                            setFormData(prev => ({
                                                ...prev,
                                                signatureUrl: ''
                                            }));
                                        }}
                                        label="Authorized Signature"
                                        existingImageUrl={formData.signatureUrl}
                                    />
                                </div>
                            </div>
                        )}
                        {/* Company Info & Logo Preview */}
                        {selectedFromId && (() => {
                            const selectedCompany = FROM_COMPANIES.find(c => c.id === selectedFromId);
                            return (
                                <div className="mt-3 bg-slate-50 p-3 rounded-lg border border-slate-100 flex items-start gap-3">
                                    {selectedCompany?.companyLogoUrl && (
                                        <div className="w-16 h-16 flex-shrink-0 bg-white rounded border border-gray-200 p-1 flex items-center justify-center overflow-hidden">
                                            <img
                                                src={selectedCompany.companyLogoUrl}
                                                alt="Company Logo"
                                                className="max-w-full max-h-full object-contain"
                                                onError={(e) => {
                                                    (e.target as HTMLImageElement).style.display = 'none';
                                                }}
                                            />
                                        </div>
                                    )}
                                    <div>
                                        <p className="text-sm font-semibold text-gray-800">{selectedCompany?.companyName}</p>
                                        <p className="text-xs text-gray-500 mt-1 whitespace-pre-wrap">{selectedCompany?.companyAddress}</p>
                                    </div>
                                </div>
                            );
                        })()}
                        {errors.fromCompany && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.fromCompany}</p>}

                        {/* From Email Field - Added below From Company */}
                        <div className="mt-4">
                            <label className={labelClasses}>From Email <span className="text-red-500">*</span></label>
                            <input
                                type="email"
                                name="fromEmail"
                                maxLength={254}
                                value={formData.fromEmail || ''}
                                onChange={handleChange}
                                placeholder="Enter From Email address (max 254 chars)"
                                className={inputClasses(!!errors.fromEmail)}
                            />
                            {errors.fromEmail && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.fromEmail}</p>}
                        </div>
                    </div>

                    {/* TO Dropdown */}
                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <label className={labelClasses}>To (Client) <span className="text-red-500">*</span></label>
                            {/* Client Type Radio Buttons */}
                            <div className="flex gap-4">
                                <label className="inline-flex items-center cursor-pointer">
                                    <input
                                        type="radio"
                                        className="form-radio text-blue-600 h-4 w-4"
                                        name="clientType"
                                        value="company"
                                        checked={clientType === 'company'}
                                        onChange={() => {
                                            setClientType('company');

                                            // Check availability
                                            const available = [...visibleToCompanies, ...visibleDynamicCompanies];
                                            if (available.length === 0) {
                                                setSelectedToId('');
                                                setIsOtherTo(true); // Auto-show inputs
                                            } else {
                                                setSelectedToId('');
                                                setIsOtherTo(false); // Default to dropdown
                                            }

                                            // Reset to Sender defaults (including Bank Details)
                                            if (selectedFromId) {
                                                handleFromCompanyChange(selectedFromId);
                                                setFormData(prev => ({ ...prev, clientType: 'company' }));
                                            } else {
                                                setFormData(prev => ({ ...prev, country: 'india', clientType: 'company' }));
                                            }
                                        }}
                                    />
                                    <span className="ml-2 text-sm text-gray-700">Company</span>
                                </label>
                                <label className="inline-flex items-center cursor-pointer">
                                    <input
                                        type="radio"
                                        className="form-radio text-blue-600 h-4 w-4"
                                        name="clientType"
                                        value="employee"
                                        checked={clientType === 'employee'}
                                        onChange={() => {
                                            setClientType('employee');

                                            // Check availability (including dummy data)
                                            const available = [...TO_EMPLOYEES, ...visibleDynamicEmployees];
                                            if (available.length === 0) {
                                                setSelectedToId('');
                                                setIsOtherTo(true); // Auto-show inputs
                                            } else {
                                                setSelectedToId('');
                                                setIsOtherTo(false); // Default to dropdown
                                            }

                                            setFormData(prev => ({
                                                ...prev,
                                                employeeName: '',
                                                employeeEmail: '',
                                                employeeAddress: '',
                                                employeeMobile: '',
                                                country: 'japan',
                                                clientType: 'employee'
                                            }));
                                            setBankDetails({
                                                bankName: '',
                                                accountNumber: '',
                                                accountHolderName: '',
                                                ifscCode: '',
                                                swiftCode: '',
                                                bankCode: '',
                                                branchName: '',
                                                branchCode: '',
                                                accountType: ''
                                            });
                                        }}
                                    />
                                    <span className="ml-2 text-sm text-gray-700">Employee</span>
                                </label>
                            </div>
                        </div>



                        {(() => {
                            const availableCompanies = [...visibleToCompanies, ...visibleDynamicCompanies.filter(c => clientType === 'company')];
                            const availableEmployees = [...TO_EMPLOYEES, ...visibleDynamicEmployees.filter(c => clientType === 'employee')];
                            const hasOptions = clientType === 'company' ? availableCompanies.length > 0 : availableEmployees.length > 0;

                            return (
                                <>
                                    {/* Dropdown - Show only if options exist */}
                                    {hasOptions && (
                                        <CustomDropdown
                                            name="toClient"
                                            hasError={!!errors.toClient}
                                            value={selectedToId}
                                            onChange={handleToClientChange}
                                            onDelete={handleDeleteClient}
                                            placeholder={`Select ${clientType === 'company' ? 'Company' : 'Employee'}...`}
                                            className={inputClasses(!!errors.toClient)}
                                            options={[
                                                ...(clientType === 'company' ? visibleToCompanies : TO_EMPLOYEES).map(c => ({
                                                    id: c.id,
                                                    label: c.companyName + (clientType === 'company' && (c as any).country ? ` (${(c as any).country})` : ''),
                                                    group: ''
                                                })),
                                                ...visibleDynamicCompanies.filter(c => clientType === 'company').map(c => ({
                                                    id: c.id,
                                                    label: c.companyName,
                                                    group: ''
                                                })),
                                                ...(clientType === 'employee' ? visibleDynamicEmployees : []).map(c => ({
                                                    id: c.id,
                                                    label: c.companyName,
                                                    group: ''
                                                })),
                                                { id: 'other', label: 'Others...', group: '' }
                                            ]}
                                            canDeleteIds={[
                                                ...visibleToCompanies.map(c => c.id),
                                                ...visibleDynamicCompanies.map(c => c.id),
                                                ...visibleDynamicEmployees.map(c => c.id)
                                            ]}
                                        />
                                    )}
                                    {errors.toClient && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.toClient}</p>}

                                    {/* Manual entry - Show if NO options exist OR "Other" is selected */}
                                    {((!hasOptions && !selectedToId) || selectedToId === 'other') && (
                                        <div className="mt-4 space-y-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-500 mb-1">{clientType === 'company' ? 'Company Name' : 'Employee Name'} <span className="text-red-500">*</span></label>
                                                <input
                                                    type="text"
                                                    name="employeeName"
                                                    maxLength={100}
                                                    placeholder={`Enter ${clientType === 'company' ? 'company' : 'employee'} name (max 100 chars)`}
                                                    className={inputClasses(!!errors.employeeName)}
                                                    value={formData.employeeName}
                                                    onChange={handleChange}
                                                />
                                                {errors.employeeName && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeName}</p>}
                                            </div>
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-500 mb-1">{clientType === 'company' ? 'Company Email' : 'Employee Email'} <span className="text-red-500">*</span></label>
                                                <input
                                                    type="email"
                                                    name="employeeEmail"
                                                    maxLength={254}
                                                    placeholder={`Enter ${clientType === 'company' ? 'company' : 'employee'} email (max 254 chars)`}
                                                    className={inputClasses(!!errors.employeeEmail)}
                                                    value={formData.employeeEmail}
                                                    onChange={handleChange}
                                                />
                                                {errors.employeeEmail && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeEmail}</p>}
                                            </div>
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-500 mb-1">{clientType === 'company' ? 'Company Address' : 'Employee Address'} <span className="text-red-500">*</span></label>
                                                <textarea
                                                    name="employeeAddress"
                                                    maxLength={500}
                                                    placeholder={`Enter ${clientType === 'company' ? 'company' : 'employee'} address (max 500 chars)`}
                                                    className={inputClasses(!!errors.employeeAddress)}
                                                    rows={2}
                                                    value={formData.employeeAddress}
                                                    onChange={handleChange}
                                                />
                                                {errors.employeeAddress && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeAddress}</p>}
                                            </div>
                                            <div>
                                                <label className="block text-xs font-semibold text-gray-500 mb-1">{clientType === 'company' ? 'Company Phone' : 'Employee Phone'} <span className="text-red-500">*</span></label>
                                                <input
                                                    type="text"
                                                    name="employeeMobile"
                                                    placeholder={`Enter ${clientType === 'company' ? 'company' : 'employee'} phone`}
                                                    className={inputClasses(!!errors.employeeMobile)}
                                                    value={formData.employeeMobile}
                                                    onChange={handleChange}
                                                />
                                                {errors.employeeMobile && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeMobile}</p>}
                                            </div>
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                        {formData.employeeName && !isOtherTo && selectedToId && selectedToId !== 'other' && (
                            <div className="mt-4 p-4 bg-gray-50 border border-gray-100 rounded-xl space-y-2">
                                <div className="flex justify-between items-start">
                                    <div>
                                        <h4 className="text-sm font-bold text-gray-800">{formData.employeeName}</h4>
                                        <p className="text-xs text-gray-500 mt-1">{formData.employeeAddress}</p>
                                    </div>
                                    <span className="px-2 py-1 bg-blue-100 text-blue-700 text-[10px] font-bold rounded-md uppercase tracking-wider">
                                        {clientType}
                                    </span>
                                </div>
                                <div className="pt-2 flex flex-col gap-2 text-xs text-gray-600">
                                    <div className="flex items-center gap-2">
                                        <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"></path></svg>
                                        {formData.employeeEmail || 'No Email provided'}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <svg className="w-4 h-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"></path></svg>
                                        {formData.employeeMobile || 'No Phone provided'}
                                    </div>
                                </div>
                                {errors.employeeName && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeName}</p>}
                                {errors.employeeEmail && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeEmail}</p>}
                                {errors.employeeAddress && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeAddress}</p>}
                                {errors.employeeMobile && <p className="mt-1 text-xs text-red-600 font-bold animate-pulse">{errors.employeeMobile}</p>}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* 2. Bank Details (Managed via Separate Screen) */}
            <div className="bg-white/80 backdrop-blur-xl rounded-3xl shadow-sm border border-gray-100 relative z-20 overflow-hidden">
                <div className="px-8 py-5 border-b border-gray-100 flex items-center justify-between gap-3 bg-gray-50/50">
                    <div className="flex items-center gap-3">
                        <div className="h-8 w-1 bg-gradient-to-b from-green-500 to-emerald-600 rounded-full"></div>
                        <h3 className="text-lg font-bold text-gray-900">Bank Details</h3>
                    </div>
                    {availableBankAccounts.length > 0 && (
                        <div className="flex items-center gap-2">
                            <label className="text-xs sm:text-sm font-medium text-gray-600 whitespace-nowrap">Quick Select:</label>
                            <select
                                value={selectedBankAccountId}
                                onChange={(e) => {
                                    const accountId = e.target.value;
                                    if (!accountId) return;

                                    if (accountId === '__clear__') {
                                        // Clear all bank fields completely to empty state
                                        setBankDetails({
                                            bankName: '',
                                            accountNumber: '',
                                            accountHolderName: '',
                                            ifscCode: '',
                                            swiftCode: '',
                                            bankCode: '',
                                            branchName: '',
                                            branchCode: '',
                                            accountType: ''
                                        });
                                        // Clear any active bank validation errors
                                        setErrors(prev => {
                                            const newErrors = { ...prev };
                                            delete newErrors.bankName;
                                            delete newErrors.accountNumber;
                                            delete newErrors.accountHolderName;
                                            delete newErrors.ifscCode;
                                            delete newErrors.swiftCode;
                                            delete newErrors.bankCode;
                                            delete newErrors.branchName;
                                            delete newErrors.branchCode;
                                            delete newErrors.accountType;
                                            return newErrors;
                                        });
                                        setSelectedBankAccountId('');
                                    } else if (accountId === '__reset__') {
                                        // Reset to sender company's default bank details
                                        let defaultBank: BankDetails | null = null;
                                        
                                        if (selectedFromId && selectedFromId !== 'other') {
                                            const company = FROM_COMPANIES.find(c => c.id === selectedFromId);
                                            const dynamicCompany = dynamicSenders.find(c => `dynamic-from-${c.companyName}` === selectedFromId);
                                            if (company?.bankDetails) {
                                                defaultBank = company.bankDetails;
                                            } else if (dynamicCompany?.bankDetails) {
                                                defaultBank = dynamicCompany.bankDetails;
                                            }
                                        } else if (clientType === 'employee' && selectedToId && selectedToId !== 'other') {
                                            const employee = TO_EMPLOYEES.find(e => e.id === selectedToId);
                                            const dynamicEmployee = dynamicClientEmployees.find(e => e.id === selectedToId || e.companyName === selectedToId);
                                            if (employee?.bankDetails) {
                                                defaultBank = employee.bankDetails;
                                            } else if (dynamicEmployee?.bankDetails) {
                                                defaultBank = dynamicEmployee.bankDetails;
                                            }
                                        }

                                        if (defaultBank) {
                                            setBankDetails({ ...defaultBank });
                                        } else {
                                            setBankDetails({
                                                bankName: '',
                                                accountNumber: '',
                                                accountHolderName: '',
                                                ifscCode: '',
                                                swiftCode: '',
                                                bankCode: '',
                                                branchName: '',
                                                branchCode: '',
                                                accountType: ''
                                            });
                                        }
                                        setSelectedBankAccountId('');
                                    } else {
                                        // Saved bank account selected
                                        setSelectedBankAccountId(accountId);
                                        const account = availableBankAccounts.find(a => a.id === accountId);
                                        if (account) {
                                            setBankDetails({
                                                bankName: account.bankName,
                                                accountNumber: account.accountNumber,
                                                accountHolderName: account.accountHolderName,
                                                ifscCode: account.ifscCode,
                                                swiftCode: account.swiftCode,
                                                bankCode: account.bankCode,
                                                branchName: account.branchName,
                                                branchCode: account.branchCode,
                                                accountType: account.accountType
                                            } as BankDetails);
                                        }
                                    }
                                }}
                                className="text-xs sm:text-sm border-gray-200 rounded-lg focus:ring-emerald-500 focus:border-emerald-500 py-1.5 px-2.5 border bg-white shadow-sm w-44 sm:w-52 max-w-[210px] truncate cursor-pointer"
                            >
                                <option value="">Quick Select Bank...</option>
                                <option value="__clear__">Clear / Reset to Default</option>
                                <option value="__reset__">Reset to Company Default</option>
                                {availableBankAccounts.length > 0 && (
                                    <optgroup label="Saved Accounts">
                                        {availableBankAccounts.map(acc => (
                                            <option key={acc.id} value={acc.id}>{acc.bankName} - {acc.accountNumber}</option>
                                        ))}
                                    </optgroup>
                                )}
                            </select>
                        </div>
                    )}
                </div>
                <div className="p-6">
                    <BankDetailsForm
                        data={{ ...bankDetails, branchName: bankDetails.branchName || '', branchCode: bankDetails.branchCode || '', accountType: bankDetails.accountType || '' }}
                        onChange={(newData) => {
                            setBankDetails({
                                ...newData,
                                branchName: newData.branchName || '',
                                accountType: newData.accountType || ''
                            });
                            if (newData.accountType && errors.accountType) {
                                setErrors(prev => {
                                    const newErrors = { ...prev };
                                    delete newErrors.accountType;
                                    return newErrors;
                                });
                            }
                        }}
                        errors={errors as any}
                        country={country}
                    />
                    <p className="text-xs text-gray-400 mt-4 px-2 italic">
                        * Use the Bank Accounts screen to manage and save these details for reuse across invoices.
                    </p>
                </div>
            </div>

            {/* 4. Services */}
            <div className="bg-white rounded-3xl border border-gray-100 p-6 relative z-10">
                <div className="flex justify-between items-center mb-6">
                    <h3 className="text-lg font-bold text-gray-900">Services <span className="text-red-500">*</span></h3>
                    {(() => {
                        const isInitialRowFilled = formData.services?.[0] && formData.services[0].hours > 0 && formData.services[0].rate > 0 && formData.services[0].description.trim() !== '';
                        return (
                            <button 
                                type="button" 
                                onClick={addService} 
                                disabled={!isInitialRowFilled}
                                className={`font-semibold text-sm transition-all ${!isInitialRowFilled ? 'text-gray-400 cursor-not-allowed' : 'text-blue-600 hover:underline'}`}
                            >
                                + Add Item
                            </button>
                        );
                    })()}
                </div>
                {
                    formData.services?.map((service, index) => (
                        <div key={service.id || index} className="grid grid-cols-[50px_1fr_120px_140px_140px_50px] gap-3 mb-4 items-start border-b border-gray-50 pb-4 last:border-0">
                            <div>
                                {index === 0 && <label className={labelClasses}>S.No</label>}
                                <input
                                    type="text"
                                    readOnly
                                    value={index + 1}
                                    className={`${inputClasses(false)} text-center font-bold text-gray-500 bg-gray-50/50 cursor-default select-none`}
                                />
                            </div>
                            <div>
                                {index === 0 && <label className={labelClasses}>Description <span className="text-red-500">*</span></label>}
                                <input 
                                    type="text" 
                                    name={`service-${index}-description`}
                                    value={service.description} 
                                    placeholder="Enter description"
                                    maxLength={500}
                                    onChange={(e) => handleServiceChange(index, 'description', e.target.value)} 
                                    className={inputClasses(!!errors[`service-${index}-description`])} 
                                />
                                {errors[`service-${index}-description`] && <p className="mt-1 text-[10px] text-red-600 font-bold animate-pulse">{errors[`service-${index}-description`]}</p>}
                            </div>
                            <div>
                                {index === 0 && <label className={labelClasses}>Hours <span className="text-red-500">*</span></label>}
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100000"
                                    name={`service-${index}-hours`}
                                    value={service.hours || ''}
                                    placeholder="0"
                                    onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                                    onWheel={(e) => (e.target as HTMLElement).blur()}
                                    onChange={(e) => {
                                        const v = e.target.value === '' ? '' : parseFloat(e.target.value);
                                        handleServiceChange(index, 'hours', v);
                                    }}
                                    className={inputClasses(!!errors[`service-${index}-hours`])}
                                />
                                {errors[`service-${index}-hours`] && <p className="mt-1 text-[10px] text-red-600 font-bold animate-pulse">{errors[`service-${index}-hours`]}</p>}
                            </div>
                            <div>
                                {index === 0 && <label className={labelClasses}>Unit Price ({getCurrencySymbol(country)}) <span className="text-red-500">*</span></label>}
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    max="100000000"
                                    name={`service-${index}-rate`}
                                    value={service.rate || ''}
                                    placeholder="0.00"
                                    onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                                    onWheel={(e) => (e.target as HTMLElement).blur()}
                                    onChange={(e) => {
                                        const v = e.target.value === '' ? '' : parseFloat(e.target.value);
                                        handleServiceChange(index, 'rate', v);
                                    }}
                                    className={inputClasses(!!errors[`service-${index}-rate`])}
                                />
                                {errors[`service-${index}-rate`] && <p className="mt-1 text-[10px] text-red-600 font-bold animate-pulse">{errors[`service-${index}-rate`]}</p>}
                            </div>
                            <div>
                                {index === 0 && <label className={labelClasses}>Amount ({getCurrencySymbol(country)})</label>}
                                <input
                                    type="text"
                                    readOnly
                                    value={formatCurrency(Math.round((service.hours * service.rate) * 100) / 100, country, true, false)}
                                    title={formatCurrency(Math.round((service.hours * service.rate) * 100) / 100, country, true, false)}
                                    className={`${inputClasses(false)} text-right font-semibold text-gray-700 bg-gray-50/50 cursor-default select-none truncate`}
                                />
                            </div>
                            <div className="flex justify-center items-center pb-1">
                                {index === 0 && <label className={`${labelClasses} invisible`}>Delete</label>}
                                <div className="flex justify-center items-center h-[50px]">
                                    {index > 0 && (
                                        <button type="button" onClick={() => removeService(index)} className="text-red-500 hover:bg-red-50 p-2 rounded-full transition-colors">🗑️</button>
                                    )}
                                </div>
                            </div>
                        </div>
                    ))
                }
                {(formData.services?.length === 0) && <p className="text-center text-gray-400 py-4">No items added.</p>}
            </div>

            {/* 5. Totals */}
            <div className="bg-slate-50 rounded-3xl p-6 md:p-8 border border-slate-100 overflow-hidden">
                <div className="flex flex-col lg:flex-row justify-between items-start gap-8 mb-4">
                    {/* Tax Controls (Left) */}
                    <div className="w-full lg:w-1/2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {country === 'india' ? (
                            <>
                                <div>
                                    <label className={labelClasses}>CGST (%)</label>
                                    <input
                                        type="number"
                                        name="cgstRate"
                                        value={formData.cgstRate}
                                        onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                                        onWheel={(e) => (e.target as HTMLElement).blur()}
                                        onChange={handleChange}
                                        className={inputClasses(false)}
                                        min="0"
                                        max="9"
                                        step="0.01"
                                    />
                                </div>
                                <div>
                                    <label className={labelClasses}>SGST (%)</label>
                                    <input
                                        type="number"
                                        name="sgstRate"
                                        value={formData.sgstRate}
                                        onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                                        onWheel={(e) => (e.target as HTMLElement).blur()}
                                        onChange={handleChange}
                                        className={inputClasses(false)}
                                        min="0"
                                        max="9"
                                        step="0.01"
                                    />
                                </div>
                            </>
                        ) : (
                            <div className="flex flex-col gap-4">
                                <div className="flex items-center gap-3 bg-white p-3 rounded-xl border border-gray-100 shadow-sm w-fit">
                                    <span className={`text-sm font-medium ${!showTaxToggle ? 'text-blue-600' : 'text-gray-400'}`}>No Tax</span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const newState = !showTaxToggle;
                                            setShowTaxToggle(newState);
                                            setFormData(prev => ({ ...prev, taxRate: newState ? 10 : 0 }));
                                        }}
                                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 ${showTaxToggle ? 'bg-gradient-to-r from-blue-500 to-indigo-600' : 'bg-gray-200'}`}
                                        role="switch"
                                        aria-checked={showTaxToggle}
                                    >
                                        <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${showTaxToggle ? 'translate-x-6' : 'translate-x-1'}`} />
                                    </button>
                                    <span className={`text-sm font-medium ${showTaxToggle ? 'text-blue-600' : 'text-gray-400'}`}>Add Consumption Tax</span>
                                </div>

                                {showTaxToggle && (
                                    <div className="animate-in fade-in slide-in-from-top-2 duration-300">
                                        <label className={labelClasses}>Consumption Tax (%)</label>
                                        <input
                                            type="number"
                                            name="taxRate"
                                            value={formData.taxRate}
                                            onKeyDown={(e) => { if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault(); }}
                                            onWheel={(e) => (e.target as HTMLElement).blur()}
                                            onChange={handleChange}
                                            className={inputClasses(false)}
                                            placeholder="Enter tax rate manually"
                                            min="0"
                                            max="10"
                                            step="0.01"
                                        />
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Summary Card (Right) */}
                    <div className="w-full lg:w-1/2 max-w-lg lg:ml-auto bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col gap-2 overflow-hidden">
                        <div className="flex justify-between items-baseline gap-4 py-1.5 border-b border-slate-100">
                            <span className="text-sm font-medium text-gray-600 shrink-0">Subtotal:</span>
                            <span className="text-sm font-semibold text-gray-800 break-all text-right select-all">
                                {formatCurrency(subTotal, country)}
                            </span>
                        </div>
                        {country === 'india' ? (
                            <>
                                <div className="flex justify-between items-baseline gap-4 py-1.5 border-b border-slate-100">
                                    <span className="text-sm font-medium text-gray-500 shrink-0">CGST ({formData.cgstRate}%):</span>
                                    <span className="text-sm font-medium text-gray-700 break-all text-right select-all">
                                        {formatCurrency(subTotal * ((formData.cgstRate || 0) / 100), country)}
                                    </span>
                                </div>
                                <div className="flex justify-between items-baseline gap-4 py-1.5 border-b border-slate-100">
                                    <span className="text-sm font-medium text-gray-500 shrink-0">SGST ({formData.sgstRate}%):</span>
                                    <span className="text-sm font-medium text-gray-700 break-all text-right select-all">
                                        {formatCurrency(subTotal * ((formData.sgstRate || 0) / 100), country)}
                                    </span>
                                </div>
                            </>
                        ) : (
                            showTaxToggle ? (
                                <div className="flex justify-between items-baseline gap-4 py-1.5 border-b border-slate-100">
                                    <span className="text-sm font-medium text-gray-500 shrink-0">Tax ({formData.taxRate}%):</span>
                                    <span className="text-sm font-medium text-gray-700 break-all text-right select-all">
                                        {formatCurrency(subTotal * ((formData.taxRate || 0) / 100), country)}
                                    </span>
                                </div>
                            ) : null
                        )}
                        {(() => {
                            const cgst = country === 'india' ? Math.round((subTotal * (formData.cgstRate || 0) / 100) * 100) / 100 : 0;
                            const sgst = country === 'india' ? Math.round((subTotal * (formData.sgstRate || 0) / 100) * 100) / 100 : 0;
                            const taxAmount = country === 'india'
                                ? (cgst + sgst)
                                : (showTaxToggle ? Math.round((subTotal * ((formData.taxRate || 0) / 100)) * 100) / 100 : 0);
                            const totalBeforeRound = subTotal + taxAmount;
                            const roundedTotal = Math.round(totalBeforeRound);
                            const roundOff = roundedTotal - totalBeforeRound;

                            return (
                                <div className="pt-2 mt-1 flex flex-col gap-2">
                                    <div className="flex justify-between items-baseline gap-4 py-1 text-sm text-gray-500">
                                        <span className="shrink-0">Round Off:</span>
                                        <span className="font-medium break-all text-right select-all">{formatCurrency(roundOff, country)}</span>
                                    </div>
                                    <div className="flex justify-between items-baseline gap-4 pt-3 border-t border-slate-200">
                                        <span className="text-lg font-bold text-gray-900 shrink-0">Grand Total:</span>
                                        <span className="text-xl font-extrabold text-blue-600 break-all text-right select-all tracking-tight">
                                            {formatCurrency(roundedTotal, country)}
                                        </span>
                                    </div>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            </div>

            <div className="flex justify-end gap-4">
                {selectedInvoice && <button type="button" onClick={clearSelection} className="px-6 py-2 border rounded-xl">Cancel</button>}
                <button
                    type="submit"
                    disabled={isSaving}
                    className="bg-blue-600 text-white px-8 py-3 rounded-xl font-bold hover:bg-blue-700 shadow-lg shadow-blue-500/30 transition-all disabled:opacity-50 flex items-center gap-2"
                >
                    {isSaving ? (
                        <>
                            <div className="animate-spin rounded-full h-4 w-4 border-2 border-white border-t-transparent"></div>
                            <span>Saving...</span>
                        </>
                    ) : (
                        <span>{selectedInvoice ? 'Save Changes' : 'Create New Invoice'}</span>
                    )}
                </button>
            </div>

            {/* Preview Overlay */}
            {
                showPreview && previewInvoice && (
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] overflow-y-auto p-4 md:p-8 flex items-start justify-center">
                        <div className="bg-gray-100 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-300 my-8">
                            {/* Preview Header */}
                            <div className="bg-white px-8 py-4 border-b border-gray-200 flex justify-between items-center sticky top-0 z-10">
                                <div>
                                    <h2 className="text-xl font-bold text-gray-900">Invoice Preview</h2>
                                    <p className="text-xs text-gray-500">Please review the details before finalizing</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowPreview(false)}
                                    className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                                >
                                    <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                    </svg>
                                </button>
                            </div>

                            {/* Preview Content */}
                            <div className="p-8">
                                <div className="bg-white shadow-lg rounded-xl overflow-hidden scale-[0.98] origin-top transform transition-transform">
                                    <InvoiceLayout {...mapInvoiceToLayoutProps(previewInvoice)} />
                                </div>
                            </div>

                            {/* Preview Footer */}
                            <div className="bg-white px-8 py-6 border-t border-gray-200 flex flex-col items-center gap-4">
                                {previewError && (
                                    <div className="w-full max-w-xl bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-center text-sm font-semibold animate-pulse flex items-center justify-center gap-2">
                                        <svg className="w-5 h-5 flex-shrink-0 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                                        </svg>
                                        <span>{previewError}</span>
                                    </div>
                                )}
                                <div className="flex flex-col sm:flex-row justify-center gap-4 w-full">
                                    <button
                                        type="button"
                                        onClick={() => setShowPreview(false)}
                                        className="px-10 py-3.5 border-2 border-gray-200 text-gray-700 rounded-2xl font-bold hover:bg-gray-50 transition-all flex items-center justify-center gap-2"
                                    >
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                                        </svg>
                                        Back to Edit
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleConfirmSave}
                                        disabled={isSaving}
                                        className="px-12 py-3.5 bg-gradient-to-r from-blue-600 to-indigo-700 text-white rounded-2xl font-bold hover:from-blue-700 hover:to-indigo-800 shadow-xl shadow-blue-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
                                    >
                                        {isSaving ? (
                                            <>
                                                <div className="animate-spin rounded-full h-5 w-5 border-2 border-white border-t-transparent"></div>
                                                Saving...
                                            </>
                                        ) : (
                                            <>
                                                <span>Confirm & Create</span>
                                                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                </svg>
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }
        </form>
    );
};

