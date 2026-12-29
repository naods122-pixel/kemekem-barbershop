import React, { useState } from 'react';
import { LOCAL_IMAGES, OWNER_LOGO_URL, imageOr, handleImageError } from './lib/imageFallback.js';   // Rev3.2: image reliability
import { shopToday } from './lib/bookingTime.js';
import SettingField from './lib/SettingField.jsx';   // Rev3.4: settings reliability
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  CreditCard,
  Download,
  Edit3,
  Eye,
  EyeOff,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Key,
  LogOut,
  Mail,
  MapPin,
  Phone,
  Plus,
  Save,
  Scissors,
  Settings,
  Shield,
  Sparkles,
  Star,
  Trash2,
  X
} from 'lucide-react';

// Extracted from App.jsx as part of a performance pass: this is the
// owner-only admin dashboard (bookings/services/team/products/settings
// management + the "not verified" guard screen). It is now loaded via
// React.lazy() from App.jsx so ordinary site visitors never download or
// parse this code — only the shop owner does, after logging in.
//
// This is a pure extraction: every line of JSX below is unchanged from
// the original App.jsx. Behavior, layout, styling, and props are
// identical — only the file boundary and prop-passing are new.
function AdminDashboardView({
  activeClientBookings,
  adminBlockSlotModal,
  adminTab,
  availableSlots,
  blockSlotForm,
  blockedSlots,
  bookingsList,
  content,
  dbStatus,
  exportBookingsCSV,
  formatTime,
  handleAboutImageUpload,
  handleBlockTimeSlot,
  handleChangePassword,
  handleDeleteBarber,
  handleDeleteLook,
  handleDeleteProduct,
  handleDeleteService,
  handleOwnerLogout,
  handleReorderProduct,
  handleSaveTimeFormat,
  handleUnblockTimeSlot,
  handleUpdateBookingStatus,
  handleApprovePayment,
  handleRejectPayment,
  handleViewReceipt,
  closeReceiptViewer,
  receiptViewer,
  rejectionReasonDraft,
  savePaymentMethod,
  savePaymentSettings,
  setPaymentConfirmDialog,
  setRejectionReasonDraft,
  isOwnerVerified,
  unresolvedPaymentOps = {},
  handleCheckPaymentOutcome,
  passwordChange,
  passwordError,
  passwordSuccess,
  paymentActionError,
  paymentActionInFlight,
  paymentConfirmDialog,
  paymentMethods,
  paymentMethodSaveStatus,
  paymentSettings,
  paymentSettingsSaveStatus,
  paymentsList,
  previewTimeFormat,
  saveSettingsField,
  settingsLoad,
  paymentSettingsLoad,
  saveStatus,
  scrollTo,
  setAdminBlockSlotModal,
  setAdminTab,
  setBlockSlotForm,
  setEditingBarber,
  setEditingLook,
  setEditingProduct,
  setEditingService,
  setIsAdminView,
  setIsBookingModalOpen,
  setOwnerLoginModal,
  setPasswordChange,
  setPasswordError,
  setPasswordSuccess,
  setPreviewTimeFormat,
  setShowConfirmPassword,
  setShowCurrentPassword,
  setShowNewPassword,
  setStep,
  showConfirmPassword,
  showCurrentPassword,
  showNewPassword,
  sortedProducts,
  t,
  td,
  timeFormatLoading,
  timeFormatSaved,
  timeFormatSetting,
  uploadError,
  user
}) {
  // Local to this view only (purely a display filter, nothing else in the
  // app needs to know about it) — everything else stays lifted to App.jsx
  // as before.
  const [paymentFilter, setPaymentFilter] = useState('review');
  const settingsReady = settingsLoad === 'loaded';                 // Rev3.4
  const paymentSettingsReady = paymentSettingsLoad === 'loaded';   // Rev3.4
  const paymentSaveMessage = [paymentSettingsSaveStatus, paymentMethodSaveStatus].find((s) => typeof s === 'string' && s.startsWith('Error')) || null;   // Rev3.4.3

  return !isOwnerVerified ? (
          // Security guard: if somehow isAdminView=true but owner is not verified, boot them
          <>
            <section className="min-h-screen flex items-center justify-center bg-zinc-950">
              <div className="text-center px-4">
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-red-500/30 bg-red-500/10 text-red-400 text-sm font-medium mb-6">
                  <Shield size={14} /> Unauthorized
                </div>
                <h2 className="text-4xl font-black text-white mb-4">Access Denied</h2>
                <p className="text-zinc-400 mb-8">Owner authentication required.</p>
                <button onClick={() => { setIsAdminView(false); setOwnerLoginModal(true); }}
                  className="bg-amber-500 hover:bg-amber-400 text-zinc-950 px-6 py-3 rounded-full font-bold transition-all">
                  Login as Owner
                </button>
              </div>
            </section>
          </>
        ) : (
          <section className="pt-24 pb-8 md:pt-28 bg-zinc-950 min-h-screen">
            <div className="max-w-7xl mx-auto px-4">

              {/* Owner Dashboard Header — 3-column layout: branding | title | actions */}
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-4 md:gap-6 mb-8 pb-6 border-b border-zinc-800">

                {/* Left: Logo + Shop Name */}
                <div className="flex items-center gap-3 justify-center md:justify-start">
                  <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-amber-500 flex-shrink-0">
                    <img src={OWNER_LOGO_URL} alt="Logo" className="w-full h-full object-cover" onError={(e) => handleImageError(e, LOCAL_IMAGES.logo)} />
                  </div>
                  <span className="text-lg md:text-xl font-bold tracking-tight text-white uppercase whitespace-nowrap">
                    {content.shopName.split(' ')[0]} <span className="font-light text-amber-500">{content.shopName.split(' ')[1] || t('lbl_barbershop_suffix')}</span>
                  </span>
                </div>

                {/* Center: Owner Dashboard Title */}
                <div className="flex flex-col items-center text-center gap-1">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 bg-amber-500/20 rounded-lg flex items-center justify-center flex-shrink-0">
                      <Shield size={16} className="text-amber-500" />
                    </div>
                    <h2 className="text-xl md:text-2xl font-bold text-white whitespace-nowrap">{t('lbl_owner_dashboard')}</h2>
                  </div>
                  <p className="text-zinc-500 text-xs flex items-center gap-1.5 flex-wrap justify-center">
                    <CheckCircle size={11} className={dbStatus === 'connected' ? 'text-green-500' : 'text-amber-500'} />
                    Signed in as <span className="text-amber-500 font-medium">{user?.email || 'owner'}</span>
                    <span className="text-zinc-700">·</span>
                    <span className={dbStatus === 'connected' ? 'text-green-500' : 'text-amber-500'}>
                      {dbStatus === 'connected' ? 'Supabase Connected' : 'Connecting…'}
                    </span>
                  </p>
                </div>

                {/* Right: Action Buttons */}
                <div className="flex items-center justify-center md:justify-end gap-2 flex-wrap">
                  {saveStatus && (
                    <span className={`text-xs px-3 py-1.5 rounded-full font-medium ${saveStatus.includes('Error') ? 'bg-red-500/10 text-red-400 border border-red-500/20' : 'bg-green-500/10 text-green-400 border border-green-500/20'}`}>
                      {saveStatus.includes('Error') ? '✗' : '✓'} {saveStatus}
                    </span>
                  )}
                  <button
                    onClick={() => scrollTo('appointments')}
                    className="text-sm font-semibold text-amber-300 border border-amber-400/40 bg-white/5 backdrop-blur-md px-4 py-2 rounded-xl hover:bg-amber-500 hover:text-black hover:shadow-[0_0_25px_rgba(245,158,11,0.35)] transition-all duration-300 flex items-center gap-2"
                  >
                    <Calendar size={14} /> {t('btn_my_bookings')}
                    {activeClientBookings.length > 0 && (
                      <span className="bg-amber-500 text-zinc-950 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">
                        {activeClientBookings.length}
                      </span>
                    )}
                  </button>
                  <button
                    onClick={() => { setStep(1); setIsBookingModalOpen(true); }}
                    className="group relative overflow-hidden bg-amber-500 text-black px-6 py-2.5 rounded-full text-sm font-bold transition-all duration-500 hover:bg-amber-400 hover:scale-110 active:scale-95 hover:shadow-[0_0_40px_rgba(245,158,11,0.55)]"
                  >
                    {t('btn_book_now')}
                  </button>
                  <button onClick={() => setIsAdminView(false)}
                    className="flex items-center gap-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_30px_rgba(245,158,11,0.25)] border border-zinc-700">
                    ← Back to Website
                  </button>
                  <button onClick={handleOwnerLogout}
                    className="flex items-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 hover:text-red-300 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_30px_rgba(245,158,11,0.25)]">
                    <LogOut size={14} /> Sign Out
                  </button>
                </div>
              </div>

              {/* Tab Navigation */}
              <div className="flex border-b border-zinc-800 mb-8 gap-1 overflow-x-auto pb-0">
                {[
                  { key: 'bookings',      label: t('lbl_manage_bookings'),  count: bookingsList.length },
                  { key: 'blocked-slots', label: t('lbl_blocked_slots'),    count: null },
                  { key: 'services',      label: t('lbl_manage_services'),  count: content.services?.length },
                  { key: 'team',          label: t('lbl_barber_profiles'),  count: content.team?.length },
                  { key: 'recent-looks',  label: t('lbl_recent_looks'),     count: content.recentLooks?.length || 0 },
                  { key: 'products',      label: t('lbl_manage_products'),  count: content.products?.length || 0 },
                  { key: 'payments',      label: t('lbl_payment_verification'), count: paymentsList.filter(p => p.status === 'pending').length || null },
                  { key: 'settings',      label: t('lbl_settings_security'), count: null },
                ].map(tab => (
                  <button key={tab.key} onClick={() => setAdminTab(tab.key)}
                    className={`pb-3 px-4 text-sm font-medium whitespace-nowrap border-b-2 transition-all flex items-center gap-1.5 ${adminTab === tab.key ? 'border-amber-500 text-amber-500' : 'border-transparent text-zinc-400 hover:text-zinc-200'}`}>
                    {tab.label}
                    {tab.count !== null && (
                      <span className={`text-xs px-1.5 py-0.5 rounded-full ${adminTab === tab.key ? 'bg-amber-500/20 text-amber-400' : 'bg-zinc-800 text-zinc-500'}`}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Tab Content: Bookings */}
              {adminTab === 'bookings' && (
                <div className="bg-zinc-900 border border-zinc-850 rounded-xl overflow-hidden shadow-2xl">
                  <div className="p-6 border-b border-zinc-850 bg-zinc-900/50 flex justify-between items-center">
                    <h3 className="text-xl font-bold text-white flex items-center gap-2"><Calendar className="text-amber-500" /> {t('lbl_recent_bookings')}</h3>
                    <button onClick={exportBookingsCSV} className="bg-zinc-800 hover:bg-zinc-750 text-zinc-300 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_30px_rgba(245,158,11,0.25)] flex items-center gap-1.5 border border-zinc-750">
                      <Download size={14} /> {t('lbl_export_csv')}
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-zinc-950/50 text-xs uppercase tracking-wider">
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_datetime')}</th>
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_client_info')}</th>
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_service')}</th>
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_barber')}</th>
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_status')}</th>
                          <th className="p-4 text-zinc-400 font-medium">{t('lbl_col_actions')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {bookingsList.length === 0 ? (
                          <tr><td colSpan="6" className="p-8 text-center text-zinc-500 text-sm">{t('lbl_no_appointments_yet')}</td></tr>
                        ) : (
                          bookingsList.map(booking => (
                            <tr key={booking.id} className="border-b border-zinc-850 hover:bg-zinc-800/10 transition-colors text-sm">
                              <td className="p-4 text-white">
                                <div className="font-semibold">{booking.date}</div>
                                <div className="text-xs text-zinc-500">{formatTime(booking.time, timeFormatSetting)}</div>
                              </td>
                              <td className="p-4 text-white">
                                <div className="font-semibold">{booking.name}</div>
                                <div className="text-xs text-zinc-400">{booking.phone}</div>
                                <div className="text-xs text-zinc-500">{booking.email}</div>
                              </td>
                              <td className="p-4 text-zinc-300 font-medium">{td(booking.serviceName)}</td>
                              <td className="p-4 text-zinc-300">{booking.barberName}</td>
                              <td className="p-4">
                                {['pending_payment', 'payment_rejected', 'expired'].includes(booking.status) ? (
                                  // Payment-gated bookings are never touched by this generic
                                  // dropdown — approve_payment/reject_payment (Payment
                                  // Verification tab) are the only way their status changes,
                                  // so a plain status edit here can't be used to bypass them.
                                  <span
                                    title={t('lbl_use_payment_verification_tab')}
                                    className="text-xs font-bold rounded-full px-3 py-1.5 border bg-zinc-800 text-zinc-400 border-zinc-700 cursor-default whitespace-nowrap"
                                  >
                                    {t(`lbl_status_booking_${booking.status}`)}
                                  </span>
                                ) : (
                                  <select 
                                    value={booking.status || 'confirmed'} 
                                    onChange={(e) => handleUpdateBookingStatus(booking.id, e.target.value)}
                                    className={`text-xs font-bold rounded-full px-3 py-1.5 outline-none cursor-pointer border focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 focus:ring-offset-zinc-900 ${
                                      booking.status === 'cancelled' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                                      booking.status === 'completed' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                                      'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                    }`}
                                  >
                                    <option value="confirmed">{t('lbl_status_confirmed')}</option>
                                    <option value="completed">{t('lbl_status_completed')}</option>
                                    <option value="cancelled">{t('lbl_status_cancelled')}</option>
                                  </select>
                                )}
                              </td>
                              <td className="p-4">
                                {booking.email && booking.status !== 'cancelled' && (
                                  <a 
                                    href={`mailto:${booking.email}?subject=Appointment Reminder: Kemekem Barbershop&body=Hi ${encodeURIComponent(booking.name)},%0D%0A%0D%0AThis is a reminder for your upcoming grooming session for ${encodeURIComponent(booking.serviceName)} with ${encodeURIComponent(booking.barberName)} on ${booking.date} at ${encodeURIComponent(formatTime(booking.time, timeFormatSetting))}.%0D%0A%0D%0ASee you soon!`}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-750 text-zinc-300 rounded-lg text-xs transition-colors border border-zinc-750"
                                  >
                                    <Mail size={12} /> {t('lbl_email_reminder')}
                                  </a>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Tab Content: Blocked Time Slots */}
              {adminTab === 'blocked-slots' && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xl font-bold text-white">{t('lbl_manage_blocked_slots')}</h3>
                    <button 
                      onClick={() => setAdminBlockSlotModal(true)}
                      className="bg-amber-500 hover:bg-amber-600 text-zinc-950 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow"
                    >
                      <Plus size={16} /> Block Time Slot
                    </button>
                  </div>

                  {/* Block Slot Modal */}
                  {adminBlockSlotModal && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
                      <div role="dialog" aria-modal="true" aria-labelledby="block-slot-title" className="bg-zinc-900 border border-zinc-850 rounded-2xl w-full max-w-md shadow-2xl p-6 relative">
                        <button onClick={() => setAdminBlockSlotModal(false)} aria-label={t('lbl_cancel_btn')} className="absolute right-4 top-4 text-zinc-500 hover:text-white">
                          <X size={20} />
                        </button>

                        <h3 id="block-slot-title" className="text-lg font-bold text-white mb-4">{t('lbl_block_time_slot')}</h3>

                        <div className="space-y-4">
                          <div>
                            <label htmlFor="block-slot-barber" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">Select Barber</label>
                            <select 
                              id="block-slot-barber"
                              value={blockSlotForm.barberId}
                              onChange={(e) => setBlockSlotForm({...blockSlotForm, barberId: e.target.value})}
                              className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            >
                              <option value="">Choose a barber...</option>
                              {content.team.map(barber => (
                                <option key={barber.id} value={barber.id}>{barber.name}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label htmlFor="block-slot-date" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">Date</label>
                            <input 
                              id="block-slot-date"
                              type="date"
                              value={blockSlotForm.date}
                              onChange={(e) => setBlockSlotForm({...blockSlotForm, date: e.target.value})}
                              className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                              min={shopToday()}
                            />
                          </div>

                          <div>
                            <label htmlFor="block-slot-time" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">Time Slot</label>
                            <select 
                              id="block-slot-time"
                              value={blockSlotForm.time}
                              onChange={(e) => setBlockSlotForm({...blockSlotForm, time: e.target.value})}
                              className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            >
                              <option value="">Select time...</option>
                              {availableSlots.map(slot => (
                                <option key={slot} value={slot}>{formatTime(slot, timeFormatSetting)}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label htmlFor="block-slot-reason" className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">{t('lbl_block_reason')}</label>
                            <select 
                              id="block-slot-reason"
                              value={blockSlotForm.reason}
                              onChange={(e) => setBlockSlotForm({...blockSlotForm, reason: e.target.value})}
                              className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            >
                              <option value="unavailable">{t('lbl_barber_unavailable')}</option>
                              <option value="on_leave">{t('lbl_barber_on_leave')}</option>
                              <option value="sick">{t('lbl_barber_sick')}</option>
                            </select>
                          </div>

                          <div className="flex gap-3 pt-4 border-t border-zinc-850">
                            <button onClick={() => setAdminBlockSlotModal(false)} className="flex-1 py-2.5 bg-zinc-800 hover:bg-zinc-750 text-white font-semibold rounded-lg transition-colors">
                              Cancel
                            </button>
                            <button onClick={handleBlockTimeSlot} className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-600 text-zinc-950 font-bold rounded-lg transition-colors">
                              Block Slot
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Display blocked slots by barber */}
                  {Object.keys(blockedSlots).length > 0 ? (
                    <div
                      className="kemekem-scroll space-y-4 overflow-y-scroll pr-2"
                      style={{ maxHeight: '420px' }}
                    >
                      {Object.entries(blockedSlots).map(([key, times]) => {
                        // Key is built as `${barberId}-${date}` (see App.jsx, where
                        // blockedSlots is loaded/updated). A plain key.split('-') breaks
                        // on EVERY hyphen — and `date` is always "YYYY-MM-DD" (2 more
                        // hyphens of its own), so this silently truncated `date` down to
                        // just the year (e.g. "2026" instead of "2026-08-10") and could
                        // also chop up a hyphenated barberId. That corrupted both the
                        // date shown below and the barberId passed to Unblock, so the
                        // Unblock button below could delete the wrong row (or none at
                        // all) and a blocked slot could get stuck blocked forever. The
                        // date is fixed-width and always at the end of the key, so
                        // matching it explicitly and treating everything before it as
                        // the barberId is safe no matter how many hyphens either part has.
                        const dateMatch = key.match(/^(.*)-(\d{4}-\d{2}-\d{2})$/);
                        const barberId = dateMatch ? dateMatch[1] : key;
                        const date = dateMatch ? dateMatch[2] : '';
                        const barber = content.team.find(b => b.id === barberId);
                        return times.length > 0 && (
                          <div key={key} className="bg-zinc-900 border border-zinc-850 rounded-xl p-4">
                            <div className="flex justify-between items-start mb-3">
                              <div>
                                <h4 className="text-white font-semibold">{barber?.name || 'Unknown Barber'}</h4>
                                <p className="text-zinc-400 text-sm">{date}</p>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {times.map(time => (
                                <button
                                  key={time}
                                  onClick={() => handleUnblockTimeSlot(barberId, date, time)}
                                  className="bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-400 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5"
                                >
                                  <Clock size={12} /> {time} <X size={12} className="ml-1" />
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="text-center py-8 bg-zinc-900/50 rounded-xl border border-zinc-850">
                      <p className="text-zinc-400">No blocked time slots. All barbers have full availability.</p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Services */}
              {adminTab === 'services' && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xl font-bold text-white">{t('lbl_grooming_menu')}</h3>
                    <button 
                      onClick={() => setEditingService({ name: '', price: '', duration: '', iconName: 'Scissors', desc: '' })}
                      className="bg-amber-500 hover:bg-amber-600 text-zinc-950 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 shadow"
                    >
                      <Plus size={16} /> {t('lbl_add_new_service')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {content.services.map(s => (
                      <div key={s.id} className="p-6 bg-zinc-900 border border-zinc-850 rounded-xl flex justify-between items-start">
                        <div>
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-amber-500 bg-amber-500/10 p-1.5 rounded-md border border-amber-500/10">
                              <Scissors size={20} />
                            </span>
                            <h4 className="font-bold text-white text-lg">{s.name}</h4>
                          </div>
                          <p className="text-sm text-zinc-400 mb-3">{s.desc}</p>
                          <div className="flex gap-4 text-xs text-zinc-500">
                            <span>{t('lbl_price')} <strong className="text-amber-500">{s.price}</strong></span>
                            <span>{t('lbl_duration')} <strong className="text-zinc-300">{s.duration}</strong></span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button onClick={() => setEditingService(s)} aria-label={`${t('lbl_edit_service')}: ${s.name}`} className="p-2 bg-zinc-850 hover:bg-zinc-800 text-zinc-300 rounded-lg hover:text-amber-500 transition-colors">
                            <Edit3 size={16} />
                          </button>
                          <button onClick={() => handleDeleteService(s.id)} aria-label={`Delete: ${s.name}`} className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab Content: Team */}
              {adminTab === 'team' && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <h3 className="text-xl font-bold text-white">{t('lbl_barber_profiles')}</h3>
                    <button 
                      onClick={() => setEditingBarber({ name: '', role: '', experience: '', rating: 4.8, email: '', img: '' })}
                      className="bg-amber-500 hover:bg-amber-600 text-zinc-950 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5"
                    >
                      <Plus size={16} /> {t('lbl_add_new_barber')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {content.team.map(b => (
                      <div key={b.id} className="bg-zinc-900 border border-zinc-850 rounded-xl overflow-hidden flex flex-col">
                        <div className="h-48 overflow-hidden relative">
                          <img src={imageOr(b.img, LOCAL_IMAGES.teamMember)} alt={b.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                        </div>
                        <div className="p-6 flex-grow flex flex-col">
                          <div className="flex justify-between items-start mb-2">
                            <div>
                              <h4 className="font-bold text-white text-lg">{b.name}</h4>
                              <p className="text-amber-500 text-sm font-medium">{b.role}</p>
                            </div>
                            <span className="text-xs font-semibold bg-zinc-950 px-2.5 py-1 rounded text-zinc-400 flex items-center gap-1 border border-zinc-800">
                              <Star size={12} className="fill-amber-500 text-amber-500" /> {b.rating}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-400 space-y-1 mt-3 mb-6 flex-grow">
                            <div>{t('lbl_experience')}: <strong className="text-zinc-200">{b.experience}</strong></div>
                            <div>{t('lbl_notification_email')}: <strong className="text-zinc-200">{b.email}</strong></div>
                          </div>
                          <div className="flex gap-2 pt-4 border-t border-zinc-850 mt-auto">
                            <button onClick={() => setEditingBarber(b)} className="flex-1 py-2 bg-zinc-850 hover:bg-zinc-800 text-zinc-300 rounded-lg text-sm font-semibold flex items-center justify-center gap-1 transition-colors">
                              <Edit3 size={14} /> {t('lbl_edit_profile')}
                            </button>
                            <button onClick={() => handleDeleteBarber(b.id)} aria-label={`Delete: ${b.name}`} className="px-3 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors flex items-center justify-center">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                 )}
              {/* Tab Content: Recent Looks */}
              {adminTab === 'recent-looks' && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-xl font-bold text-white flex items-center gap-2">
                        <Sparkles size={20} className="text-amber-500" /> {t('lbl_recent_looks')} ({content.recentLooks?.length || 0}/10)
                      </h3>
              
                      <p className="text-xs text-zinc-400 mt-1">{t('lbl_manage_looks_desc')}</p>
                    </div>
                    <button 
                      onClick={() => setEditingLook({ title: '', img: '' })}
                      disabled={content.recentLooks && content.recentLooks.length >= 10}
                      className="bg-amber-500 hover:bg-amber-600 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 transition-all"
                    >
                      <Plus size={16} /> {t('lbl_add_new_look')}
                    </button>
                  </div>

                  {content.recentLooks && content.recentLooks.length >= 10 && (
                    <div className="p-4 bg-amber-500/10 border border-amber-500/25 rounded-xl text-xs text-amber-500">
                      {t('lbl_looks_limit_warning')}
                    </div>
                  )}

                  {content.recentLooks && content.recentLooks.length > 0 ? (
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                      {content.recentLooks.map(look => (
                        <div key={look.id} className="bg-zinc-900 border border-zinc-850 rounded-xl overflow-hidden flex flex-col group relative">
                          <div className="aspect-[4/5] overflow-hidden relative bg-zinc-950">
                            <img src={look.img} alt="Haircut look" loading="lazy" decoding="async" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                          </div>
                          <div className="p-3 flex gap-2 border-t border-zinc-850">
                            <button 
                              onClick={() => setEditingLook(look)}
                              className="flex-1 py-1.5 bg-amber-500 hover:bg-amber-600 text-zinc-950 rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                            >
                              <Edit3 size={12} /> {t('lbl_replace_image')}
                            </button>
                            <button 
                              onClick={() => handleDeleteLook(look.id)}
                              aria-label="Delete this look"
                              className="px-2.5 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors flex items-center justify-center"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-12 text-center rounded-xl border border-zinc-850 bg-zinc-900/50">
                      <Sparkles size={40} className="text-zinc-700 mx-auto mb-3" />
                      <p className="text-zinc-400 text-sm">{t('lbl_no_looks_added')}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Products */}
              {adminTab === 'products' && (
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-xl font-bold text-white flex items-center gap-2">
                        <ImageIcon size={20} className="text-amber-500" /> {t('lbl_manage_products')} ({content.products?.length || 0})
                      </h3>
                      <p className="text-xs text-zinc-400 mt-1">{t('lbl_manage_products_desc')}</p>
                    </div>
                    <button
                      onClick={() => setEditingProduct({ name: '', price: '', description: '', phone: content.contact.phone, img: '' })}
                      className="bg-amber-500 hover:bg-amber-600 text-zinc-950 px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-1.5 transition-all"
                    >
                      <Plus size={16} /> {t('lbl_add_new_product')}
                    </button>
                  </div>

                  {content.products && content.products.length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                      {sortedProducts.map((p, idx, arr) => (
                        <div key={p.id} className="bg-zinc-900 border border-zinc-850 rounded-xl overflow-hidden flex flex-col">
                          <div className="aspect-[4/5] overflow-hidden relative bg-zinc-950">
                            <img src={imageOr(p.img, LOCAL_IMAGES.product)} alt={p.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                          </div>
                          <div className="p-5 flex-grow flex flex-col">
                            <h4 className="font-bold text-white text-lg">{p.name}</h4>
                            <p className="text-amber-500 font-bold text-sm mt-1">{p.price}</p>
                            <p className="text-xs text-zinc-500 mt-2 flex items-center gap-1.5">
                              <Phone size={12} /> {p.phone || content.contact.phone}
                            </p>
                            <div className="flex items-center gap-2 pt-4 mt-4 border-t border-zinc-850">
                              <button
                                onClick={() => handleReorderProduct(p.id, 'up')}
                                disabled={idx === 0}
                                aria-label={`${t('lbl_move_up')}: ${p.name}`}
                                className="p-2 bg-zinc-850 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-300 rounded-lg transition-colors"
                              >
                                <ChevronUp size={16} />
                              </button>
                              <button
                                onClick={() => handleReorderProduct(p.id, 'down')}
                                disabled={idx === arr.length - 1}
                                aria-label={`${t('lbl_move_down')}: ${p.name}`}
                                className="p-2 bg-zinc-850 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-300 rounded-lg transition-colors"
                              >
                                <ChevronDown size={16} />
                              </button>
                              <button onClick={() => setEditingProduct(p)} className="flex-1 py-2 bg-zinc-850 hover:bg-zinc-800 text-zinc-300 rounded-lg text-sm font-semibold flex items-center justify-center gap-1 transition-colors">
                                <Edit3 size={14} /> {t('lbl_edit_product')}
                              </button>
                              <button onClick={() => handleDeleteProduct(p.id)} aria-label={`Delete: ${p.name}`} className="px-3 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg transition-colors flex items-center justify-center">
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-12 text-center rounded-xl border border-zinc-850 bg-zinc-900/50">
                      <ImageIcon size={40} className="text-zinc-700 mx-auto mb-3" />
                      <p className="text-zinc-400 text-sm">{t('lbl_no_products_added')}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Tab Content: Payment Verification */}
              {adminTab === 'payments' && (() => {
                const filterFns = {
                  // "Needs review" is defined purely by the payment still
                  // being undecided — matching the tab badge's own count
                  // exactly. A booking's hold can lapse (status becomes
                  // 'expired') while its payment sits waiting on a real
                  // decision; that shouldn't make it unreachable. The
                  // booking-status badge on each row still shows "Expired"
                  // plainly, so the admin isn't misled about the slot.
                  review: (p) => p.status === 'pending',
                  approved: (p) => p.status === 'approved',
                  rejected: (p) => p.status === 'rejected',
                  expired: (p, b) => b?.status === 'expired',
                  cancelled: (p, b) => b?.status === 'cancelled',
                  all: () => true,
                };
                const rows = paymentsList
                  .map(p => ({ payment: p, booking: bookingsList.find(b => b.id === p.booking_id) }))
                  .filter(({ payment, booking }) => filterFns[paymentFilter](payment, booking))
                  .sort((a, b) => new Date(b.payment.submitted_at) - new Date(a.payment.submitted_at));

                const filters = [
                  { key: 'review', label: t('lbl_filter_needs_review') },
                  { key: 'approved', label: t('lbl_status_approved') },
                  { key: 'rejected', label: t('lbl_status_payment_rejected') },
                  { key: 'expired', label: t('lbl_status_expired') },
                  { key: 'cancelled', label: t('lbl_status_cancelled') },
                  { key: 'all', label: t('lbl_filter_all') },
                ];

                return (
                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl overflow-hidden shadow-2xl">
                    <div className="p-6 border-b border-zinc-850 bg-zinc-900/50">
                      <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-4"><CreditCard className="text-amber-500" /> {t('lbl_payment_verification')}</h3>
                      <div className="flex flex-wrap gap-2">
                        {filters.map(f => (
                          <button
                            key={f.key}
                            onClick={() => setPaymentFilter(f.key)}
                            className={`text-xs font-semibold px-3 py-1.5 rounded-full border transition-colors ${
                              paymentFilter === f.key
                                ? 'bg-amber-500 border-amber-500 text-zinc-950'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {paymentActionError && (
                      <div className="mx-6 mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 flex items-center gap-2">
                        <AlertCircle size={16} /> {paymentActionError}
                      </div>
                    )}

                    <div className="p-4 md:p-6 space-y-4">
                      {rows.length === 0 ? (
                        <div className="p-12 text-center rounded-xl border border-zinc-850 bg-zinc-900/50">
                          <CreditCard size={40} className="text-zinc-700 mx-auto mb-3" />
                          <p className="text-zinc-400 text-sm">{t('lbl_no_payments_found')}</p>
                        </div>
                      ) : (
                        rows.map(({ payment, booking }) => {
                          const methodName = paymentMethods.find(m => m.id === payment.payment_method)?.method_name || payment.payment_method;
                          const isActing = paymentActionInFlight === payment.id;
                          // Actionable purely on the payment's own status —
                          // see the "Needs review" filter above for why.
                          // Rev1: a payment whose approve/reject outcome is unconfirmed stays locked until it is checked.
                          const unresolved = unresolvedPaymentOps[payment.id];
                          const canAct = payment.status === 'pending' && !unresolved;
                          return (
                            <div key={payment.id} className="rounded-xl border border-zinc-850 bg-zinc-950/50 p-4 md:p-5">
                              <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-4">
                                {/* Customer + booking info */}
                                <div className="space-y-1 min-w-0">
                                  <p className="text-white font-semibold truncate">{booking?.name || t('lbl_unknown')}</p>
                                  <p className="text-xs text-zinc-400 truncate">{booking?.phone}</p>
                                  <p className="text-xs text-zinc-500 truncate">{booking?.email}</p>
                                  <p className="text-xs text-zinc-400 pt-1">{td(booking?.serviceName)} · {booking?.barberName}</p>
                                  <p className="text-xs text-zinc-500">{booking?.date} · {booking?.time ? formatTime(booking.time, timeFormatSetting) : ''}</p>
                                </div>

                                {/* Payment info */}
                                <div className="space-y-1 min-w-0">
                                  <p className="text-white font-semibold">{payment.amount} {paymentSettings?.currency || 'ETB'} <span className="text-zinc-500 font-normal">· {methodName}</span></p>
                                  <p className="text-xs text-zinc-500">{t('lbl_submitted')}: {new Date(payment.submitted_at).toLocaleString()}</p>
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                      payment.status === 'approved' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                                      payment.status === 'rejected' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                                      'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                    }`}>{t(`lbl_payment_status_${payment.status}`)}</span>
                                    {booking && (
                                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                                        booking.status === 'confirmed' ? 'bg-green-500/10 text-green-400 border-green-500/20' :
                                        booking.status === 'cancelled' ? 'bg-zinc-700/40 text-zinc-400 border-zinc-600/30' :
                                        booking.status === 'expired' ? 'bg-zinc-700/40 text-zinc-400 border-zinc-600/30' :
                                        booking.status === 'payment_rejected' ? 'bg-red-500/10 text-red-400 border-red-500/20' :
                                        'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                      }`}>{t(`lbl_status_booking_${booking.status}`)}</span>
                                    )}
                                  </div>
                                  {unresolved && (
                                    <p role="note" className="text-xs text-amber-200/90 pt-1 leading-relaxed">{t('lbl_payment_unresolved_guidance')}</p>
                                  )}
                                  {payment.status === 'rejected' && payment.rejection_reason && (
                                    <p className="text-xs text-red-400/80 pt-1">{t('lbl_rejection_reason')}: {payment.rejection_reason}</p>
                                  )}
                                </div>

                                {/* Actions */}
                                <div className="flex md:flex-col gap-2 md:items-stretch">
                                  <button
                                    onClick={() => handleViewReceipt(payment)}
                                    className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-3.5 py-2.5 rounded-lg border border-zinc-700 transition-colors whitespace-nowrap"
                                  >
                                    <Eye size={14} /> {t('lbl_view_receipt')}
                                  </button>
                                  {unresolved && (
                                    <>
                                      <span className="text-[11px] font-bold px-2 py-1 rounded-lg border bg-amber-500/10 text-amber-300 border-amber-500/30 text-center">{t('lbl_payment_outcome_badge')}</span>
                                      {/* Rev2: READ-ONLY reconciliation. There is deliberately no "try again" button here. */}
                                      <button
                                        disabled={isActing}
                                        onClick={() => handleCheckPaymentOutcome(payment.id)}
                                        className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 text-xs font-semibold bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 px-3.5 py-2.5 rounded-lg border border-amber-500/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        {t('lbl_check_payment_status')}
                                      </button>
                                    </>
                                  )}
                                  {canAct && (
                                    <>
                                      <button
                                        disabled={isActing}
                                        onClick={() => setPaymentConfirmDialog({ paymentId: payment.id, action: 'approve' })}
                                        className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 text-xs font-semibold bg-green-500/10 hover:bg-green-500/20 text-green-400 px-3.5 py-2.5 rounded-lg border border-green-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        <Check size={14} /> {t('lbl_approve')}
                                      </button>
                                      <button
                                        disabled={isActing}
                                        onClick={() => { setRejectionReasonDraft(''); setPaymentConfirmDialog({ paymentId: payment.id, action: 'reject' }); }}
                                        className="flex-1 md:flex-initial flex items-center justify-center gap-1.5 text-xs font-semibold bg-red-500/10 hover:bg-red-500/20 text-red-400 px-3.5 py-2.5 rounded-lg border border-red-500/20 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                      >
                                        <X size={14} /> {t('lbl_reject')}
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Tab Content: Settings */}
              {adminTab === 'settings' && (
                <div className="max-w-3xl mx-auto space-y-6">
                  {!settingsReady && (
                    <div role="status" id="settings-load-notice" className={settingsLoad === 'loading' ? 'rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200' : 'p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-sm'}>
                      {settingsLoad === 'failed' ? t('lbl_settings_load_failed') : settingsLoad === 'missing' ? t('lbl_settings_missing') : t('lbl_settings_loading')}
                    </div>
                  )}
                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-6 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <Settings size={18} className="text-amber-500" /> {t('lbl_general_website_settings')}
                    </h4>
                    
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="settings-shop-name" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_shop_name')}</label>
                          <SettingField
                            id="settings-shop-name"
                            type="text"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            value={content.shopName}
                            disabled={!settingsReady}
                            onCommit={(v) => saveSettingsField('shopName', 'shopName', v)}
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-hero-btn" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_hero_button_text')}</label>
                          <SettingField
                            id="settings-hero-btn"
                            type="text"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            value={content.hero.btnText}
                            disabled={!settingsReady}
                            onCommit={(v) => saveSettingsField('hero', 'btnText', v)}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="settings-hero-headline" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_hero_headline')}</label>
                        <SettingField
                          id="settings-hero-headline"
                          type="text"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={content.hero.title}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('hero', 'title', v)}
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-hero-subtitle" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_hero_subtitle')}</label>
                        <SettingField
                          as="textarea"
                          id="settings-hero-subtitle"
                          rows="3"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors resize-none animate-none"
                          value={content.hero.subtitle}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('hero', 'subtitle', v)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-6 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <MapPin size={18} className="text-amber-500" /> {t('lbl_contact_info_hours')}
                    </h4>
                    
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="settings-address" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_business_address')}</label>
                        <SettingField
                          id="settings-address"
                          type="text"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={content.contact.address}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('contact', 'address', v)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="settings-phone" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_phone')}</label>
                          <SettingField
                            id="settings-phone"
                            type="text"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            value={content.contact.phone}
                            disabled={!settingsReady}
                            onCommit={(v) => saveSettingsField('contact', 'phone', v)}
                          />
                        </div>
                        <div>
                          <label htmlFor="settings-hours" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_operating_hours_text')}</label>
                          <SettingField
                            id="settings-hours"
                            type="text"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                            value={content.contact.hours}
                            disabled={!settingsReady}
                            onCommit={(v) => saveSettingsField('contact', 'hours', v)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Time Format Settings */}
                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-4 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <Clock size={18} className="text-amber-500" /> {t('lbl_time_format_settings')}
                    </h4>
                    <p className="text-zinc-400 text-xs mb-6">
                      Select how time should be displayed throughout the booking system. Changes apply immediately to all customers.
                    </p>
                    
                    <div className="space-y-6">
                      {/* Format Selection */}
                      <div>
                        <label className="block text-xs text-zinc-400 mb-3 font-medium uppercase tracking-wider">{t('lbl_select_time_format')}</label>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          {[
                            { value: '24hour', label: t('lbl_format_24hour') },
                            { value: '12hour', label: t('lbl_format_12hour') },
                            { value: 'ethiopian', label: t('lbl_format_ethiopian') }
                          ].map(option => (
                            <button
                              key={option.value}
                              onClick={() => setPreviewTimeFormat(option.value)}
                              className={`p-4 rounded-xl border-2 transition-all text-left ${
                                previewTimeFormat === option.value
                                  ? 'border-amber-500 bg-amber-500/10 text-white'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                              }`}
                            >
                              <div className="font-semibold text-sm">{option.label}</div>
                              <div className="text-xs opacity-70 mt-1">
                                {option.value === '24hour' && formatTime('14:00', '24hour')}
                                {option.value === '12hour' && formatTime('14:00', '12hour')}
                                {option.value === 'ethiopian' && formatTime('14:00', 'ethiopian')}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Live Preview */}
                      <div>
                        <h5 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
                          <Eye size={14} className="text-amber-500" /> {t('lbl_preview_format')}
                        </h5>
                        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2">
                          <p className="text-xs text-zinc-400 mb-3">{t('lbl_time_format_sample')}</p>
                          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                            {['09:00', '12:00', '14:00', '17:00', '20:00', '21:00'].map(time => (
                              <div key={time} className="text-center p-2 bg-zinc-900 rounded-lg border border-zinc-800">
                                <div className="text-xs text-zinc-500 mb-1">{time}</div>
                                <div className="font-mono text-sm text-amber-500">
                                  {formatTime(time, previewTimeFormat)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Save Button */}
                      <div className="flex gap-3">
                        <button
                          onClick={handleSaveTimeFormat}
                          disabled={timeFormatLoading || previewTimeFormat === timeFormatSetting || !settingsReady}
                          className="flex-1 py-3 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-zinc-950 font-bold rounded-xl transition-colors flex items-center justify-center gap-2"
                        >
                          {timeFormatLoading ? (
                            <>
                              <div className="animate-spin">⟳</div> Saving...
                            </>
                          ) : (
                            <>
                              <Save size={16} /> {t('lbl_save_time_format')}
                            </>
                          )}
                        </button>
                      </div>

                      {/* Success Message */}
                      {timeFormatSaved && (
                        <div className="p-3 bg-green-500/10 border border-green-500/30 rounded-xl text-green-400 text-sm flex items-center gap-2">
                          <Check size={16} /> {t('lbl_time_format_saved')}
                        </div>
                      )}

                      {/* Current Format Display */}
                      <div className="p-3 bg-zinc-950 border border-zinc-800 rounded-xl">
                        <p className="text-xs text-zinc-400">
                          {t('lbl_current_format')} <span className="font-semibold text-amber-500">
                            {timeFormatSetting === '24hour' && t('lbl_format_24hour')}
                            {timeFormatSetting === '12hour' && t('lbl_format_12hour')}
                            {timeFormatSetting === 'ethiopian' && t('lbl_format_ethiopian')}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* About Section Content — small heading, main title, description */}
                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-4 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <Edit3 size={18} className="text-amber-500" /> {t('lbl_about_section_content')}
                    </h4>
                    <p className="text-zinc-400 text-xs mb-6">{t('lbl_about_content_description')}</p>

                    <div className="space-y-4">
                      <div>
                        <label htmlFor="settings-about-small-heading" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_about_small_heading')}</label>
                        <SettingField
                          id="settings-about-small-heading"
                          type="text"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={content.about.smallHeading}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('about', 'smallHeading', v)}
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-about-title" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_about_main_title')}</label>
                        <SettingField
                          id="settings-about-title"
                          type="text"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={content.about.title}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('about', 'title', v)}
                        />
                      </div>

                      <div>
                        <label htmlFor="settings-about-text" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_about_description_text')}</label>
                        <SettingField
                          as="textarea"
                          id="settings-about-text"
                          rows="5"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors resize-none animate-none"
                          value={content.about.text}
                          disabled={!settingsReady}
                          onCommit={(v) => saveSettingsField('about', 'text', v)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* About Section Image Upload */}
                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-4 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <ImageIcon size={18} className="text-amber-500" /> {t('lbl_about_section_image')}
                    </h4>
                    <p className="text-zinc-400 text-xs mb-6">{t('lbl_about_image_description')}</p>
                    
                    <div className="space-y-6">
                      {/* Current Image Preview */}
                      {content.about.customImage && (
                        <div>
                          <label className="block text-xs text-zinc-400 mb-3 font-medium uppercase tracking-wider">{t('lbl_current_about_image')}</label>
                          <div className="relative w-full h-64 rounded-xl overflow-hidden border border-zinc-800 bg-zinc-950">
                            <img 
                              src={content.about.customImage} 
                              alt="About Section"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        </div>
                      )}

                      {/* Image Upload Input */}
                      <div>
                        <label htmlFor="settings-about-image" className="block text-xs text-zinc-400 mb-3 font-medium uppercase tracking-wider">{t('lbl_about_image_upload')}</label>
                        <div className="relative">
                          <input 
                            id="settings-about-image"
                            type="file"
                            accept="image/*"
                            onChange={(e) => handleAboutImageUpload(e)}
                            disabled={!settingsReady}
                            className="w-full p-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors cursor-pointer file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-amber-500 file:text-zinc-950 hover:file:bg-amber-600"
                          />
                        </div>
                        <p className="text-xs text-zinc-500 mt-2">Recommended: Min 1600x1600px, Max 5MB, JPG/PNG</p>
                      </div>

                      {/* Remove Custom Image Button */}
                      {content.about.customImage && (
                        <button
                          onClick={() => saveSettingsField('about', 'customImage', null)}
                          disabled={!settingsReady}
                          className="w-full py-2.5 px-4 bg-red-500/20 hover:bg-red-500/30 text-red-400 font-medium rounded-xl transition-colors border border-red-500/30 text-sm"
                        >
                          {t('lbl_remove_custom_image')}
                        </button>
                      )}

                      {uploadError && (
                        <div className="p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-sm">
                          {uploadError}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-1 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <CreditCard size={18} className="text-amber-500" /> {t('lbl_payment_settings')}
                    </h4>
                    <p className="text-zinc-400 text-xs mt-3 mb-4">{t('lbl_payment_settings_desc')}</p>
                    {!paymentSettingsReady && (
                      <div role="status" id="payment-settings-load-notice" className={paymentSettingsLoad === 'loading' ? 'mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200' : 'mb-4 p-3 bg-red-500/10 border border-red-500/30 rounded-xl text-red-400 text-sm'}>
                        {paymentSettingsLoad === 'failed' ? t('lbl_payment_settings_load_failed') : paymentSettingsLoad === 'missing' ? t('lbl_payment_settings_missing') : t('lbl_payment_settings_loading')}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-4 mb-6">
                      <div>
                        <label htmlFor="settings-payment-amount" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_booking_amount')}</label>
                        <SettingField
                          id="settings-payment-amount"
                          type="number"
                          min="0"
                          step="0.01"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={paymentSettings?.booking_amount ?? ''}
                          disabled={!paymentSettingsReady}
                          onCommit={(v) => savePaymentSettings({ booking_amount: v })}
                        />
                      </div>
                      <div>
                        <label htmlFor="settings-payment-currency" className="block text-xs text-zinc-400 mb-1.5 font-medium uppercase tracking-wider">{t('lbl_currency')}</label>
                        <SettingField
                          id="settings-payment-currency"
                          type="text"
                          maxLength="6"
                          className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors"
                          value={paymentSettings?.currency || ''}
                          disabled={!paymentSettingsReady}
                          onCommit={(v) => savePaymentSettings({ currency: v.trim().toUpperCase() || 'ETB' })}
                        />
                      </div>
                    </div>

                    {(!paymentSettings || !(Number(paymentSettings.booking_amount) > 0) || !paymentMethods.some(m => m.is_enabled)) && (
                      <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                        {t('lbl_payment_not_ready_warning')}
                      </div>
                    )}

                    <h5 className="text-sm font-bold text-white mb-3 uppercase tracking-wider">{t('lbl_payment_methods')}</h5>
                    <div className="space-y-3">
                      {paymentMethods.map(m => (
                        <div key={m.id} className="rounded-xl border border-zinc-850 bg-zinc-950/50 p-4">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-sm font-bold text-white">{m.method_name}</span>
                            <button
                              onClick={() => savePaymentMethod(m.id, { is_enabled: !m.is_enabled })}
                              className={`text-[11px] font-bold px-3 py-1 rounded-full border transition-colors ${
                                m.is_enabled
                                  ? 'bg-green-500/10 text-green-400 border-green-500/20'
                                  : 'bg-zinc-800 text-zinc-500 border-zinc-700'
                              }`}
                            >
                              {m.is_enabled ? t('lbl_enabled') : t('lbl_disabled')}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1 font-medium uppercase tracking-wider">{t('lbl_account_holder')}</label>
                              <SettingField
                                type="text"
                                className="w-full p-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-white text-sm outline-none focus:border-amber-500 transition-colors"
                                value={m.account_holder_name || ''}
                                onCommit={(v) => savePaymentMethod(m.id, { account_holder_name: v })}
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-zinc-500 mb-1 font-medium uppercase tracking-wider">{t('lbl_account_number')}</label>
                              <SettingField
                                type="text"
                                className="w-full p-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-white text-sm outline-none focus:border-amber-500 transition-colors font-mono"
                                value={m.account_number || ''}
                                onCommit={(v) => savePaymentMethod(m.id, { account_number: v })}
                              />
                            </div>
                          </div>
                          <div className="mt-3">
                            <label className="block text-[11px] text-zinc-500 mb-1 font-medium uppercase tracking-wider">{t('lbl_instructions')}</label>
                            <SettingField
                              as="textarea"
                              rows="2"
                              className="w-full p-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-white text-sm outline-none focus:border-amber-500 transition-colors resize-none"
                              value={m.instructions || ''}
                              onCommit={(v) => savePaymentMethod(m.id, { instructions: v })}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    {(paymentSettingsSaveStatus || paymentMethodSaveStatus) && (
                      <div className={`mt-4 text-center p-3 font-semibold text-sm rounded-xl border ${
                        paymentSettingsSaveStatus === 'error' || paymentMethodSaveStatus === 'error' || paymentSaveMessage
                          ? 'bg-red-500/10 text-red-400 border-red-500/20'
                          : 'bg-amber-500/10 text-amber-500 border-amber-500/20 animate-pulse'
                      }`}>
                        {paymentSaveMessage || (paymentSettingsSaveStatus === 'error' || paymentMethodSaveStatus === 'error' ? t('lbl_payment_settings_save_error') : t('lbl_payment_settings_saved'))}
                      </div>
                    )}
                  </div>

                  <div className="bg-zinc-900 border border-zinc-850 rounded-xl p-6">
                    <h4 className="text-lg font-bold text-white mb-6 border-b border-zinc-800 pb-3 flex items-center gap-2">
                      <Key size={18} className="text-amber-500" /> {t('lbl_security_admin_passcode')}
                    </h4>
                    <p className="text-zinc-400 text-xs mb-4">{t('lbl_update_password_desc')}</p>
                    
                    <div className="space-y-4 mb-6">
                      {/* Current Password */}
                      <div>
                        <label htmlFor="pw-current" className="block text-xs text-zinc-400 mb-2 font-medium uppercase tracking-wider">{t('lbl_current_password')}</label>
                        <div className="relative">
                          <input 
                            id="pw-current"
                            type={showCurrentPassword ? 'text' : 'password'} 
                            autoComplete="current-password"
                            className="w-full p-3 bg-zinc-950 border border-zinc-800 rounded-xl text-white outline-none focus:border-amber-500 transition-colors font-mono pr-10"
                            placeholder={t('lbl_enter_current_password')}
                            value={passwordChange.current}
                            onChange={(e) => setPasswordChange({ ...passwordChange, current: e.target.value })}
                          />
                          <button 
                            onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                            type="button"
                            aria-label={showCurrentPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-3.5 text-zinc-500 hover:text-white transition-colors"
                          >
                            {showCurrentPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      {/* New Password */}
                      <div>
                        <label htmlFor="pw-new" className="block text-xs text-zinc-400 mb-2 font-medium uppercase tracking-wider">{t('lbl_new_password')}</label>
                        <div className="relative">
                          <input 
                            id="pw-new"
                            type={showNewPassword ? 'text' : 'password'} 
                            autoComplete="new-password"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors font-mono pr-10"
                            placeholder={t('lbl_enter_new_password')}
                            value={passwordChange.new}
                            onChange={(e) => setPasswordChange({ ...passwordChange, new: e.target.value })}
                          />
                          <button 
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            type="button"
                            aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-3.5 text-zinc-500 hover:text-white transition-colors"
                          >
                            {showNewPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>

                      {/* Confirm Password */}
                      <div>
                        <label htmlFor="pw-confirm" className="block text-xs text-zinc-400 mb-2 font-medium uppercase tracking-wider">{t('lbl_confirm_new_password')}</label>
                        <div className="relative">
                          <input 
                            id="pw-confirm"
                            type={showConfirmPassword ? 'text' : 'password'} 
                            autoComplete="new-password"
                            className="w-full p-3 bg-zinc-950 border border-zinc-850 rounded-xl text-white outline-none focus:border-amber-500 transition-colors font-mono pr-10"
                            placeholder={t('lbl_reenter_new_password')}
                            value={passwordChange.confirm}
                            onChange={(e) => setPasswordChange({ ...passwordChange, confirm: e.target.value })}
                          />
                          <button 
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            type="button"
                            aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-3.5 text-zinc-500 hover:text-white transition-colors"
                          >
                            {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="bg-zinc-950/50 border border-zinc-800 rounded-lg p-4 mb-6">
                      <p className="text-xs text-zinc-400 font-medium mb-2 uppercase">{t('lbl_password_requirements')}</p>
                      <ul className="text-xs text-zinc-500 space-y-1">
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          {t('lbl_min_8_chars')}
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          {t('lbl_one_uppercase')}
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          {t('lbl_one_lowercase')}
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          {t('lbl_one_number')}
                        </li>
                        <li className="flex items-center gap-2">
                          <span className="w-1.5 h-1.5 bg-amber-500 rounded-full"></span>
                          {t('lbl_one_special')}
                        </li>
                      </ul>
                    </div>

                    {passwordError && (
                      <div className="p-3 mb-4 bg-red-500/10 text-red-500 border border-red-500/20 rounded-lg text-xs">
                        <p className="font-semibold mb-1">❌ {t('lbl_error')}</p>
                        <p>{td(passwordError)}</p>
                      </div>
                    )}

                    {passwordSuccess && (
                      <div className="p-3 mb-4 bg-green-500/10 text-green-500 border border-green-500/20 rounded-lg text-xs flex items-start gap-2">
                        <CheckCircle size={16} className="flex-shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold mb-1">✓ {t('lbl_success_lbl')}</p>
                          <p>{td(passwordSuccess)}</p>
                        </div>
                      </div>
                    )}

                    <div className="flex gap-3">
                      <button 
                        onClick={() => {
                          setPasswordChange({ current: '', new: '', confirm: '' });
                          setPasswordError('');
                          setPasswordSuccess('');
                        }}
                        className="flex-1 py-3 bg-zinc-800 hover:bg-zinc-750 text-white rounded-lg text-sm font-semibold transition-colors border border-zinc-700"
                      >
                        {t('lbl_clear')}
                      </button>
                      <button 
                        onClick={handleChangePassword}
                        className="flex-1 py-3 bg-amber-500 hover:bg-amber-600 text-zinc-950 rounded-lg text-sm font-bold transition-colors flex items-center justify-center gap-2"
                      >
                        <Shield size={16} /> {t('lbl_update_password')}
                      </button>
                    </div>
                  </div>

                  {saveStatus && (
                    <div className="text-center p-3 font-semibold text-sm bg-amber-500/10 text-amber-500 border border-amber-500/20 rounded-xl animate-pulse">
                      {td(saveStatus)}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Approve/Reject confirmation dialog — shared by every row's buttons above */}
            {paymentConfirmDialog && (() => {
              const payment = paymentsList.find(p => p.id === paymentConfirmDialog.paymentId);
              const booking = payment ? bookingsList.find(b => b.id === payment.booking_id) : null;
              const isApprove = paymentConfirmDialog.action === 'approve';
              const isActing = paymentActionInFlight === paymentConfirmDialog.paymentId;
              if (!payment) return null;
              return (
                <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
                  <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-5 md:p-6 shadow-2xl">
                    <h3 className="text-lg font-bold text-white mb-1">
                      {isApprove ? t('lbl_confirm_approve_title') : t('lbl_confirm_reject_title')}
                    </h3>
                    <p className="text-sm text-zinc-400 mb-4">
                      {isApprove ? t('lbl_confirm_approve_desc') : t('lbl_confirm_reject_desc')}
                    </p>
                    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-3.5 mb-4 text-sm space-y-1">
                      <p className="text-white font-semibold">{booking?.name}</p>
                      <p className="text-zinc-400 text-xs">{booking?.date} · {booking?.time ? formatTime(booking.time, timeFormatSetting) : ''} · {td(booking?.serviceName)}</p>
                      <p className="text-amber-400 font-bold text-sm pt-1">{payment.amount} {paymentSettings?.currency || 'ETB'}</p>
                    </div>

                    {!isApprove && (
                      <div className="mb-4">
                        <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-zinc-400">{t('lbl_rejection_reason')}</label>
                        <textarea
                          rows="3"
                          value={rejectionReasonDraft}
                          onChange={(e) => setRejectionReasonDraft(e.target.value)}
                          placeholder={t('lbl_rejection_reason_placeholder')}
                          className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-xl text-white text-sm outline-none focus:border-amber-500 transition-colors resize-none"
                        />
                      </div>
                    )}

                    {paymentActionError && (
                      <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{paymentActionError}</div>
                    )}

                    <div className="flex gap-3">
                      <button
                        disabled={isActing}
                        onClick={() => { setPaymentConfirmDialog(null); setRejectionReasonDraft(''); }}
                        className="flex-1 py-2.5 rounded-xl border border-zinc-800 text-white text-sm font-medium hover:bg-zinc-900 transition-colors disabled:opacity-50"
                      >
                        {t('lbl_cancel')}
                      </button>
                      <button
                        disabled={isActing || (!isApprove && !rejectionReasonDraft.trim())}
                        onClick={() => isApprove ? handleApprovePayment(payment.id) : handleRejectPayment(payment.id, rejectionReasonDraft)}
                        className={`flex-1 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${
                          isApprove ? 'bg-green-500 hover:bg-green-600 text-zinc-950' : 'bg-red-500 hover:bg-red-600 text-white'
                        }`}
                      >
                        {isActing && <div className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin" />}
                        {isApprove ? t('lbl_approve') : t('lbl_reject')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Receipt viewer — signed URL only, never persisted, never a public URL */}
            {receiptViewer && (
              <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={closeReceiptViewer}>
                <div className="relative w-full max-w-2xl max-h-[90vh] rounded-2xl border border-zinc-800 bg-zinc-950 p-4 md:p-6 shadow-2xl overflow-auto" onClick={(e) => e.stopPropagation()}>
                  <button onClick={closeReceiptViewer} aria-label={t('lbl_cancel_btn')} className="absolute top-3 right-3 rounded-full border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 hover:text-white hover:border-amber-400 transition-colors">
                    <X size={18} />
                  </button>
                  <h3 className="text-white font-bold mb-4 flex items-center gap-2"><FileText size={18} className="text-amber-500" /> {t('lbl_view_receipt')}</h3>
                  {receiptViewer.loading ? (
                    <div className="py-16 text-center text-zinc-500 text-sm">{t('lbl_loading')}</div>
                  ) : receiptViewer.error || !receiptViewer.url ? (
                    <div className="py-16 text-center">
                      <AlertCircle size={32} className="text-zinc-700 mx-auto mb-3" />
                      <p className="text-zinc-400 text-sm">{receiptViewer.error || t('lbl_receipt_unavailable')}</p>
                    </div>
                  ) : receiptViewer.mimeType === 'application/pdf' ? (
                    <div className="space-y-3">
                      <iframe src={receiptViewer.url} title="Receipt" className="w-full h-[60vh] rounded-xl border border-zinc-800 bg-white" />
                      <a href={receiptViewer.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs text-amber-400 hover:text-amber-300">
                        <ExternalLink size={12} /> {t('lbl_open_in_new_tab')}
                      </a>
                    </div>
                  ) : (
                    <img src={receiptViewer.url} alt="Receipt" className="w-full max-h-[70vh] object-contain rounded-xl border border-zinc-800" />
                  )}
                </div>
              </div>
            )}

          </section>
        );
}

export default AdminDashboardView;
