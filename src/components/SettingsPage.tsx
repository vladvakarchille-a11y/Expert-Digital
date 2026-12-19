import React, { useEffect, useState } from 'react';
import { Save, Upload, ShieldCheck, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { getInitials, safeImageUrl } from '../lib/utils.ts';
import { Button, Card, Field, Input, Select, Textarea } from './ui/primitives.tsx';

export function SettingsPage() {
  const {
    profile,
    settings,
    updateLocalSettings,
    updateLocalProfile,
    handleLogout,
    language,
  } = useApp();

  const [companyForm, setCompanyForm] = useState({
    companyName: 'Expert Digital',
    logoUrl: '' as string | null,
    email: '',
    phone: '',
    address: '',
    website: '',
    description: '',
    currency: 'MAD',
    dateFormat: 'DD/MM/YYYY',
    language: 'fr' as 'fr' | 'en',
    theme: 'light' as 'light' | 'dark',
    notifyNewClients: true,
    notifyPayments: true,
    notifyDeadlines: true,
    notifyTasks: true,
    notifyUnpaidInvoices: true,
    deadlineAlertDays: 7,
  });

  const [profileForm, setProfileForm] = useState({
    fullName: '',
    avatarUrl: '' as string | null,
  });

  const [savingCompany, setSavingCompany] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (settings) {
      setCompanyForm({
        companyName: settings.companyName || 'Expert Digital',
        logoUrl: settings.logoUrl,
        email: settings.email || '',
        phone: settings.phone || '',
        address: settings.address || '',
        website: settings.website || '',
        description: settings.description || '',
        currency: settings.currency || 'MAD',
        dateFormat: settings.dateFormat || 'DD/MM/YYYY',
        language: (settings.language as 'fr' | 'en') || 'fr',
        theme: (settings.theme as 'light' | 'dark') || 'light',
        notifyNewClients: Boolean(settings.notifyNewClients),
        notifyPayments: Boolean(settings.notifyPayments),
        notifyDeadlines: Boolean(settings.notifyDeadlines),
        notifyTasks: settings.notifyTasks !== undefined ? Boolean(settings.notifyTasks) : true,
        notifyUnpaidInvoices: settings.notifyUnpaidInvoices !== undefined ? Boolean(settings.notifyUnpaidInvoices) : true,
        deadlineAlertDays: Number(settings.deadlineAlertDays ?? 7),
      });
    }
  }, [settings]);

  useEffect(() => {
    if (profile) {
      setProfileForm({
        fullName: profile.fullName || '',
        avatarUrl: profile.avatarUrl,
      });
    }
  }, [profile]);

  const handleImageFile = (
    e: React.ChangeEvent<HTMLInputElement>,
    cb: (dataUrl: string) => void,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast.error('Format accepté : PNG, JPEG ou WebP uniquement.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('L’image ne doit pas dépasser 2 Mo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') cb(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const saveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCompany(true);
    try {
      const res = await authFetch('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...companyForm,
          logoUrl: companyForm.logoUrl || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');
      updateLocalSettings(body.settings);
      toast.success('Paramètres de l’entreprise enregistrés.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSavingCompany(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await authFetch('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileForm.fullName,
          avatarUrl: profileForm.avatarUrl || null,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Mise à jour impossible.');
      updateLocalProfile(body.user);
      toast.success('Profil administrateur mis à jour.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
          {language === 'en' ? 'Settings' : 'Paramètres'}
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Gérez les informations de votre agence, votre profil et vos préférences applicatives.
        </p>
      </div>

      {/* Company Info & App Preferences */}
      <Card className="p-6">
        <form onSubmit={saveCompany} className="space-y-6">
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
              Informations de l’entreprise
            </h3>
            <p className="text-xs text-slate-500">Utilisées sur l’interface et dans les rapports PDF exportés.</p>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800">
              {safeImageUrl(companyForm.logoUrl) ? (
                <img
                  src={safeImageUrl(companyForm.logoUrl)!}
                  alt="Logo"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                'LOGO'
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#101828] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
                  <Upload className="h-3.5 w-3.5" />
                  Importer le logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => handleImageFile(e, (url) => setCompanyForm((f) => ({ ...f, logoUrl: url })))}
                  />
                </label>
                {companyForm.logoUrl && (
                  <button
                    type="button"
                    onClick={() => setCompanyForm((f) => ({ ...f, logoUrl: null }))}
                    className="text-xs text-red-600 hover:underline cursor-pointer"
                  >
                    Retirer
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-400">PNG, JPEG ou WebP (max 2 Mo)</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nom de l’entreprise" required>
              <Input
                value={companyForm.companyName}
                onChange={(e) => setCompanyForm((f) => ({ ...f, companyName: e.target.value }))}
                required
              />
            </Field>
            <Field label="E-mail professionnel">
              <Input
                type="email"
                value={companyForm.email}
                onChange={(e) => setCompanyForm((f) => ({ ...f, email: e.target.value }))}
                placeholder="contact@expertdigital.ma"
              />
            </Field>
            <Field label="Téléphone">
              <Input
                value={companyForm.phone}
                onChange={(e) => setCompanyForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+212 5 22 00 00 00"
              />
            </Field>
            <Field label="Site web">
              <Input
                value={companyForm.website}
                onChange={(e) => setCompanyForm((f) => ({ ...f, website: e.target.value }))}
                placeholder="https://expertdigital.ma"
              />
            </Field>
            <Field label="Adresse">
              <Input
                value={companyForm.address}
                onChange={(e) => setCompanyForm((f) => ({ ...f, address: e.target.value }))}
                placeholder="Casablanca, Maroc"
              />
            </Field>
          </div>

          <Field label="Description de l’activité">
            <Textarea
              rows={2}
              value={companyForm.description}
              onChange={(e) => setCompanyForm((f) => ({ ...f, description: e.target.value }))}
            />
          </Field>

          <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
            <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white mb-4">
              Paramètres de l’application
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Field label="Devise par défaut">
                <Select
                  value={companyForm.currency}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, currency: e.target.value }))}
                >
                  <option value="MAD">MAD (Dirham)</option>
                  <option value="EUR">EUR (Euro)</option>
                  <option value="USD">USD (Dollar)</option>
                  <option value="XOF">XOF (CFA)</option>
                </Select>
              </Field>
              <Field label="Format de date">
                <Select
                  value={companyForm.dateFormat}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, dateFormat: e.target.value }))}
                >
                  <option value="DD/MM/YYYY">JJ/MM/AAAA</option>
                  <option value="MM/DD/YYYY">MM/JJ/AAAA</option>
                  <option value="YYYY-MM-DD">AAAA-MM-JJ</option>
                  <option value="DD MMM YYYY">JJ MMM AAAA</option>
                </Select>
              </Field>
              <Field label="Langue">
                <Select
                  value={companyForm.language}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, language: e.target.value as 'fr' | 'en' }))}
                >
                  <option value="fr">Français</option>
                  <option value="en">English</option>
                </Select>
              </Field>
              <Field label="Thème visuel">
                <Select
                  value={companyForm.theme}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, theme: e.target.value as 'light' | 'dark' }))}
                >
                  <option value="light">Clair (Light)</option>
                  <option value="dark">Sombre (Dark)</option>
                </Select>
              </Field>
            </div>

            <div className="mt-5 space-y-2.5">
              <p className="text-[13px] font-medium text-slate-700 dark:text-slate-300">Préférences de notification</p>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={companyForm.notifyNewClients}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, notifyNewClients: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes nouveaux clients enregistrés
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={companyForm.notifyPayments}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, notifyPayments: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes paiements reçus ou en attente
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={companyForm.notifyDeadlines}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, notifyDeadlines: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Rappels d’échéances (projets, calendrier et contrats)
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={companyForm.notifyTasks}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, notifyTasks: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes tâches, rendez-vous et validations en attente
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={companyForm.notifyUnpaidInvoices}
                  onChange={(e) => setCompanyForm((f) => ({ ...f, notifyUnpaidInvoices: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
                Alertes factures impayées et en retard
              </label>
              <div className="pt-2 max-w-xs">
                <Field label="Délai d’alerte avant échéance (jours)">
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={companyForm.deadlineAlertDays}
                    onChange={(e) =>
                      setCompanyForm((f) => ({
                        ...f,
                        deadlineAlertDays: Math.min(60, Math.max(1, Number(e.target.value || 7))),
                      }))
                    }
                  />
                </Field>
              </div>
            </div>
          </div>

          <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button type="submit" loading={savingCompany}>
              <Save className="h-3.5 w-3.5" />
              Enregistrer les paramètres
            </Button>
          </div>
        </form>
      </Card>

      {/* Admin Profile */}
      <Card className="p-6">
        <form onSubmit={saveProfile} className="space-y-5">
          <div className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
              Profil administrateur
            </h3>
          </div>

          <div className="flex items-center gap-4">
            {safeImageUrl(profileForm.avatarUrl) ? (
              <img
                src={safeImageUrl(profileForm.avatarUrl)!}
                alt={profileForm.fullName}
                referrerPolicy="no-referrer"
                className="h-14 w-14 rounded-xl object-cover shrink-0"
              />
            ) : (
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#101828] text-sm font-bold text-white dark:bg-blue-600">
                {getInitials(profileForm.fullName || profile?.email || 'AD')}
              </div>
            )}
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-[#101828] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
              <Upload className="h-3.5 w-3.5" />
              Changer la photo
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => handleImageFile(e, (url) => setProfileForm((f) => ({ ...f, avatarUrl: url })))}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Nom complet" required>
              <Input
                value={profileForm.fullName}
                onChange={(e) => setProfileForm((f) => ({ ...f, fullName: e.target.value }))}
                required
              />
            </Field>
            <Field label="Adresse e-mail (Google Auth)">
              <Input value={profile?.email || ''} disabled />
            </Field>
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={savingProfile}>
              <Save className="h-3.5 w-3.5" />
              Mettre à jour le profil
            </Button>
          </div>
        </form>
      </Card>

      {/* Security */}
      <Card className="p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-[#101828] dark:text-white">
                Sécurité & session
              </h3>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-500 max-w-lg">
                L’authentification administrateur est protégée par Firebase Auth et Google Sign-In avec vérification cryptographique côté serveur. La gestion du mot de passe et de la double authentification s’effectue directement depuis votre compte Google.
              </p>
            </div>
          </div>
          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
            Déconnexion
          </Button>
        </div>
      </Card>
    </div>
  );
}
