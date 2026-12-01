import React, { useState, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { InvoiceList } from '../components/InvoiceList';
import { CustomDatePicker } from '../components/CustomDatePicker';
import { Invoice } from '../types';
import { generateInvoicePDF } from '../services/pdfService';
import { Modal } from '../components/Modal';
import { useAuth } from '../contexts/AuthContext';
import {
    deleteInvoice,
    getAllInvoices
} from '../services/apiService';
import InvoiceLayout from '../src/components/InvoiceLayout';
import { mapInvoiceToLayoutProps } from '../src/utils/invoiceMapping';

export const InvoicesPage: React.FC = () => {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { companyInfo, user } = useAuth();
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [invoiceToDelete, setInvoiceToDelete] = useState<string | null>(null);
    const [showLanguageModal, setShowLanguageModal] = useState(false);
    const [selectedLangInvoice, setSelectedLangInvoice] = useState<Invoice | null>(null);
    const [selectedLanguage, setSelectedLanguage] = useState<'en' | 'ja' | 'both'>('en');
    const [searchTerm, setSearchTerm] = useState('');
    const [fromDate, setFromDate] = useState<string>('');
    const [toDate, setToDate] = useState<string>('');
    const [downloadedIds, setDownloadedIds] = useState<Set<string>>(new Set());
    const [showPreview, setShowPreview] = useState(false);
    const [previewInvoice, setPreviewInvoice] = useState<Invoice | null>(null);

    const loadInvoices = useCallback(async () => {
        try {
            setIsLoading(true);
            setError(null);
            // Pass user.id to API for backend isolation
            const response = await getAllInvoices(user?.id);
            setInvoices(Array.isArray(response) ? response : []);
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : 'Failed to load invoices';
            console.error('Error loading invoices:', errorMessage);
            setError(errorMessage);
            setInvoices([]);
        } finally {
            setIsLoading(false);
        }
    }, [user?.id]);

    useEffect(() => {
        loadInvoices();
    }, [loadInvoices]);

    const handleDeleteClick = useCallback((id: string) => {
        setInvoiceToDelete(id);
        setIsDeleteModalOpen(true);
    }, []);

    const confirmDelete = useCallback(async () => {
        if (invoiceToDelete) {
            try {
                await deleteInvoice(invoiceToDelete);
                setInvoices(prev => prev.filter(inv => inv.id !== invoiceToDelete));
                setError(null);
                alert('Invoice deleted successfully!');
            } catch (err) {
                const errorMessage = err instanceof Error ? err.message : 'Failed to delete invoice';
                setError(errorMessage);
                alert(errorMessage);
            }
        }
        setIsDeleteModalOpen(false);
        setInvoiceToDelete(null);
    }, [invoiceToDelete]);

    const handleDownloadClick = useCallback((invoice: Invoice) => {
        if (downloadedIds.has(invoice.id)) {
            const confirmAgain = window.confirm("the pdf is getting downloaded.do you want to download it again?");
            if (!confirmAgain) return;
        }
        setSelectedLangInvoice(invoice);
        setShowLanguageModal(true);
    }, [downloadedIds]);

    const handleDownload = useCallback(async (language: 'en' | 'ja' | 'both') => {
        if (selectedLangInvoice) {
            // Use the snapshot company info from the invoice if available, otherwise fall back to user's current company info
            const invoiceCompanyInfo = selectedLangInvoice.companyInfo || companyInfo;
            const invoiceToProcess = selectedLangInvoice;

            setShowLanguageModal(false);
            setSelectedLangInvoice(null);

            try {
                if (language === 'both') {
                    // Execute sequentially to prevent concurrent i18n global state mutations mixing EN & JA
                    await generateInvoicePDF(invoiceToProcess, 'en', invoiceCompanyInfo, true);
                    await generateInvoicePDF(invoiceToProcess, 'ja', invoiceCompanyInfo, true);
                    setDownloadedIds(prev => new Set([...prev, invoiceToProcess.id]));
                    setTimeout(() => {
                        alert('Both English and Japanese invoices downloaded successfully!');
                    }, 150);
                } else {
                    await generateInvoicePDF(invoiceToProcess, language, invoiceCompanyInfo);
                    setDownloadedIds(prev => new Set([...prev, invoiceToProcess.id]));
                }
            } catch (error) {
                console.error('Error generating PDF:', error);
                alert('Failed to generate PDF. Please try again.');
            }
        }
    }, [selectedLangInvoice, companyInfo]);

    const handleCloseLanguageModal = useCallback(() => {
        setShowLanguageModal(false);
        setSelectedLangInvoice(null);
    }, []);

    const handlePreviewClick = useCallback((invoice: Invoice) => {
        setPreviewInvoice(invoice);
        setShowPreview(true);
    }, []);

    const handleCopyClick = useCallback((invoice: Invoice) => {
        navigate('/dashboard', { state: { copyInvoice: invoice, invoices } });
    }, [navigate, invoices]);

    // Helper to normalize any date string to YYYY-MM-DD
    const normalizeToYYYYMMDD = (dateStr: any): string => {
        if (!dateStr) return '';
        const str = typeof dateStr === 'string' ? dateStr : String(dateStr);
        const trimmed = str.trim();

        // 1. Check for YYYY-MM-DD (standard)
        if (trimmed.match(/^\d{4}-\d{2}-\d{2}/)) {
            return trimmed.split('T')[0];
        }

        // 2. Check for MM/DD/YYYY (en-US output from sample data)
        const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
        if (slashMatch) {
            const [_, month, day, year] = slashMatch;
            return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
        }

        // 3. Fallback: Try Date parsing (risky due to timezone, but better than nothing)
        const d = new Date(trimmed);
        if (!isNaN(d.getTime())) {
            return d.toISOString().split('T')[0];
        }

        return trimmed;
    };

    // Filter invoices based on search term and date
    const filteredInvoices = (Array.isArray(invoices) ? invoices : []).filter(invoice => {
        if (!invoice) return false;
        // Text search filter
        const searchLower = (searchTerm || '').trim().toLowerCase();
        const num = String(invoice.invoiceNumber || '').toLowerCase();
        const name = String(invoice.employeeName || '').toLowerCase();
        const email = String(invoice.employeeEmail || '').toLowerCase();
        const matchesText = !searchLower || (
            num.includes(searchLower) ||
            name.includes(searchLower) ||
            email.includes(searchLower)
        );

        // Date filter
        let matchesDate = true;
        if (fromDate || toDate) {
            try {
                const invoiceDate = normalizeToYYYYMMDD(invoice.date || '');
                if (fromDate && invoiceDate < fromDate) matchesDate = false;
                if (toDate && invoiceDate > toDate) matchesDate = false;
            } catch (error) {
                console.error("Date filter error", error);
                matchesDate = true;
            }
        }

        return matchesText && matchesDate;
    });

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-slate-50">
            <main className="max-w-7xl mx-auto py-10 px-4 sm:px-6 lg:px-8">
                {/* Header Section */}
                <div className="mb-8">
                    <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-4">
                            {/* Back Arrow Button */}
                            <button
                                onClick={() => navigate(-1)}
                                className="p-2 rounded-lg font-medium transition-all duration-200 text-gray-700 hover:bg-gray-100 hover:text-gray-900"
                                title="Go back"
                            >
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                                </svg>
                            </button>
                            <div>
                                <h1 className="text-3xl font-bold text-gray-900 mb-2">All Invoices</h1>
                                <p className="text-gray-600">View and manage all your invoices</p>
                            </div>
                        </div>
                        <div className="flex items-center space-x-2 bg-blue-50 px-4 py-2 rounded-lg border border-blue-200">
                            <span className="text-2xl font-bold text-blue-600">{invoices.length}</span>
                            <span className="text-sm text-gray-600 font-medium">{t('invoice.title')}s</span>
                        </div>
                    </div>

                    {/* Search Bar */}
                    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4 relative">
                        <div className="flex items-center gap-4">
                            {/* Text Search */}
                            <div className="relative flex-1">
                                <svg className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                                </svg>
                                <input
                                    type="text"
                                    placeholder="Search by invoice number, employee name, or email..."
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                                />
                            </div>

                            {/* Date Filter - Calendar Icon in Right Corner */}
                            {/* Date Filter - Standard Input */}
                            {/* Date Filter - Range Input */}
                            <div className="flex items-center gap-3">
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-medium text-gray-500">From</span>
                                    <div className="w-36">
                                        <CustomDatePicker
                                            value={fromDate}
                                            onChange={(e) => setFromDate(e.target.value)}
                                            placeholder="DD/MM/YYYY"
                                            title="From date"
                                        />
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-sm font-medium text-gray-500">To</span>
                                    <div className="w-36">
                                        <CustomDatePicker
                                            value={toDate}
                                            onChange={(e) => setToDate(e.target.value)}
                                            placeholder="DD/MM/YYYY"
                                            title="To date"
                                        />
                                    </div>
                                </div>
                                {(fromDate || toDate) && (
                                    <button
                                        onClick={() => {
                                            setFromDate('');
                                            setToDate('');
                                        }}
                                        className="text-gray-500 hover:text-red-600 px-2 transition-colors duration-200"
                                        title="Clear dates"
                                    >
                                        Clear
                                    </button>
                                )}
                            </div>
                        </div>

                        {(searchTerm || fromDate || toDate) && (
                            <div className="mt-3 flex items-center justify-between">
                                <p className="text-sm text-gray-600">
                                    Showing <span className="font-semibold text-blue-600">{filteredInvoices.length}</span> of <span className="font-semibold">{invoices.length}</span> invoices
                                </p>
                                <button
                                    onClick={() => {
                                        setSearchTerm('');
                                        setFromDate('');
                                        setToDate('');
                                    }}
                                    className="text-sm text-blue-600 hover:text-blue-800 font-medium"
                                >
                                    Clear all filters
                                </button>
                            </div>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="mb-6 bg-red-50 border-l-4 border-red-500 p-4 rounded-lg shadow-sm">
                        <div className="flex items-center justify-between">
                            <p className="text-red-700 font-medium">Error: {error}</p>
                            <button
                                onClick={() => setError(null)}
                                className="text-red-600 text-sm hover:underline ml-4"
                            >
                                Dismiss
                            </button>
                        </div>
                    </div>
                )}

                {/* Invoices List */}
                {isLoading ? (
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center">
                        <div className="text-4xl mb-3 animate-spin">⏳</div>
                        <p className="text-lg text-gray-600 font-medium">Loading invoices...</p>
                    </div>
                ) : filteredInvoices.length === 0 ? (
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center">
                        <svg className="w-16 h-16 text-gray-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                        </svg>
                        <p className="text-lg text-gray-600 font-medium mb-2">
                            {searchTerm ? 'No invoices found matching your search' : 'No invoices yet'}
                        </p>
                        <p className="text-sm text-gray-500">
                            {searchTerm ? 'Try adjusting your search terms' : 'Create your first invoice from the home page'}
                        </p>
                    </div>
                ) : (
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
                        <InvoiceList
                            invoices={filteredInvoices}
                            onEdit={(invoice) => {
                                // Navigate to dashboard with invoice data to pre-fill the form
                                navigate('/dashboard', { state: { editInvoice: invoice, invoices } });
                            }}
                            onCopy={handleCopyClick}
                            onDelete={handleDeleteClick}
                            onDownload={handleDownloadClick}
                            onPreview={handlePreviewClick}
                        />
                    </div>
                )
                }

                {/* Delete Confirmation Modal */}
                <Modal
                    isOpen={isDeleteModalOpen}
                    onClose={() => setIsDeleteModalOpen(false)}
                    onConfirm={confirmDelete}
                    title={t('form.deleteConfirm')}
                    description={t('form.deleteConfirmDesc')}
                />

                {/* Language Selection Modal */}
                <div className={`fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 transition-opacity duration-200 ${showLanguageModal ? 'opacity-100 z-50' : 'opacity-0 -z-10 pointer-events-none'}`}>
                    <div className={`bg-white rounded-xl shadow-2xl p-6 w-full max-w-md transform transition-all duration-200 ${showLanguageModal ? 'scale-100' : 'scale-95'}`}>
                        <h3 className="text-lg font-semibold text-gray-900 mb-4">{t('download.selectLanguage')}</h3>
                        <p className="text-sm text-gray-600 mb-4">{t('download.selectLanguageDesc')}</p>
                        <div className="space-y-3 mb-6">
                            <button
                                onClick={() => setSelectedLanguage('en')}
                                className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-colors ${selectedLanguage === 'en' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
                            >
                                <span className="font-medium">{t('download.english')}</span>
                                <span className="text-sm text-gray-500 block mt-1">{t('download.englishDesc')}</span>
                            </button>
                            <button
                                onClick={() => setSelectedLanguage('ja')}
                                className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-colors ${selectedLanguage === 'ja' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
                            >
                                <span className="font-medium">{t('download.japanese')}</span>
                                <span className="text-sm text-gray-500 block mt-1">{t('download.japaneseDesc')}</span>
                            </button>
                            <button
                                onClick={() => setSelectedLanguage('both')}
                                className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-colors ${selectedLanguage === 'both' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-blue-300'}`}
                            >
                                <span className="font-medium">Both (English & Japanese)</span>
                                <span className="text-sm text-gray-500 block mt-1">Download both English and Japanese invoices simultaneously</span>
                            </button>
                        </div>
                        <div className="flex justify-end space-x-3">
                            <button
                                onClick={handleCloseLanguageModal}
                                className="px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg transition-colors"
                            >
                                {t('app.actions.cancel')}
                            </button>
                            <button
                                onClick={() => handleDownload(selectedLanguage)}
                                className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors flex items-center"
                            >
                                <span>{t('download.downloadPdf')}</span>
                                <svg className="w-4 h-4 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>

                {/* Preview Overlay */}
                {showPreview && previewInvoice && (
                    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] overflow-y-auto p-4 md:p-8 flex items-start justify-center">
                        <div className="bg-gray-100 rounded-3xl w-full max-w-5xl shadow-2xl overflow-hidden animate-in fade-in zoom-in duration-300 my-8">
                            {/* Preview Header */}
                            <div className="bg-white px-8 py-4 border-b border-gray-200 flex justify-between items-center sticky top-0 z-10">
                                <div>
                                    <h2 className="text-xl font-bold text-gray-900">Invoice Preview</h2>
                                    <p className="text-xs text-gray-500">Viewing invoice details</p>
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
                            <div className="bg-white px-8 py-6 border-t border-gray-200 flex flex-wrap justify-center gap-4">
                                <button
                                    type="button"
                                    onClick={() => setShowPreview(false)}
                                    className="px-10 py-3.5 border-2 border-gray-200 text-gray-700 rounded-2xl font-bold hover:bg-gray-50 transition-all flex items-center justify-center gap-2"
                                >
                                    Close Preview
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const targetInvoice = previewInvoice;
                                        setShowPreview(false);
                                        handleCopyClick(targetInvoice);
                                    }}
                                    className="px-8 py-3.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-2xl font-bold hover:from-indigo-700 hover:to-purple-700 shadow-lg shadow-indigo-500/20 transition-all flex items-center justify-center gap-2"
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                    </svg>
                                    Copy Invoice
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </main>
        </div>
    );
};
