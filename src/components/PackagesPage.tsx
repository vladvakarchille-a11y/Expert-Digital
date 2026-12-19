import React, { useEffect, useState } from 'react';
import {
  Package,
  Plus,
  Pencil,
  Trash2,
  Check,
  Power,
  X,
  Clock,
  Users,
  FolderKanban,
} from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '../context/AppContext.tsx';
import { authFetch } from '../lib/firebase.ts';
import { formatCurrency, safeImageUrl } from '../lib/utils.ts';
import type { ServicePackage } from '../types/models.ts';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusText,
  Textarea,
} from './ui/primitives.tsx';

export function PackagesPage() {
  const { currency, language, triggerRefresh, setActiveRoute, setQuickCreateMode } = useApp();

  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServicePackage | null>(null);
  const [deleting, setDeleting] = useState<ServicePackage | null>(null);
  const [busy, setBusy] = useState(false);
  const [brokenImages, setBrokenImages] = useState<Record<number, boolean>>({});

  const [form, setForm] = useState({
    code: '',
    title: '',
    subtitle: '',
    description: '',
    price: '',
    billingCycle: 'Mensuel',
    duration: 'Engagement mensuel',
    accentColor: '#2563EB',
    isActive: true,
    features: [] as string[],
  });
  const [newFeature, setNewFeature] = useState('');

  const loadPackages = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/packages');
      if (!res.ok) throw new Error('Erreur de chargement des packs.');
      const data = await res.json();
      setPackages(data.packages ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPackages();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      code: '',
      title: '',
      subtitle: '',
      description: '',
      price: '',
      billingCycle: 'Mensuel',
      duration: 'À définir',
      accentColor: '#2563EB',
      isActive: true,
      features: [],
    });
    setNewFeature('');
    setModalOpen(true);
  };

  const openEdit = (pkg: ServicePackage) => {
    setEditing(pkg);
    setForm({
      code: pkg.code,
      title: pkg.title,
      subtitle: pkg.subtitle ?? '',
      description: pkg.description,
      price: pkg.price !== null && pkg.price !== undefined ? String(Number(pkg.price)) : '',
      billingCycle: pkg.billingCycle,
      duration: pkg.duration,
      accentColor: pkg.accentColor || '#2563EB',
      isActive: pkg.isActive,
      features: Array.isArray(pkg.features) ? [...pkg.features] : [],
    });
    setNewFeature('');
    setModalOpen(true);
  };

  const addFeature = () => {
    const trimmed = newFeature.trim();
    if (!trimmed) return;
    setForm((f) => ({ ...f, features: [...f.features, trimmed] }));
    setNewFeature('');
  };

  const removeFeature = (idx: number) => {
    setForm((f) => ({ ...f, features: f.features.filter((_, i) => i !== idx) }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      toast.error('Veuillez renseigner le titre et la description.');
      return;
    }
    setBusy(true);
    try {
      const payload = {
        code: form.code.trim() || undefined,
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        description: form.description.trim(),
        features: form.features,
        price: form.price.trim() === '' ? null : Number(form.price),
        billingCycle: form.billingCycle,
        duration: form.duration,
        accentColor: form.accentColor,
        isActive: form.isActive,
        imageUrl: editing?.imageUrl ?? null,
      };
      const url = editing ? `/api/packages/${editing.id}` : '/api/packages';
      const method = editing ? 'PUT' : 'POST';
      const res = await authFetch(url, { method, body: JSON.stringify(payload) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Enregistrement impossible.');

      toast.success(editing ? 'Pack mis à jour.' : 'Nouveau pack créé.');
      setModalOpen(false);
      await loadPackages();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggle = async (pkg: ServicePackage) => {
    try {
      const res = await authFetch(`/api/packages/${pkg.id}/toggle`, { method: 'PATCH' });
      if (!res.ok) throw new Error('Modification du statut impossible.');
      toast.success(`Pack ${pkg.isActive ? 'désactivé' : 'activé'}.`);
      await loadPackages();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/packages/${deleting.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Suppression impossible.');
      toast.success('Pack supprimé.');
      setDeleting(null);
      await loadPackages();
      triggerRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erreur.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
            {language === 'en' ? 'Service Packages' : 'Nos Packs'}
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Configurez les offres, livrables et tarifs commerciaux de l’agence Expert Digital.
          </p>
        </div>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-3.5 w-3.5" />
          Nouveau pack
        </Button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[460px] rounded-xl" />
          ))}
        </div>
      ) : packages.length === 0 ? (
        <EmptyState
          icon={Package}
          title="Aucun pack disponible"
          description="Créez votre première offre de service pour l’attribuer à vos clients."
          actionLabel="Créer un pack"
          onAction={openCreate}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {packages.map((pkg) => {
            const img = safeImageUrl(pkg.imageUrl);
            const showFallback = !img || brokenImages[pkg.id];
            return (
              <Card
                key={pkg.id}
                className="flex flex-col overflow-hidden transition-all duration-150 hover:border-slate-300 dark:hover:border-slate-700"
              >
                {/* Visual header */}
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-100 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-800">
                  {showFallback ? (
                    <div
                      className="flex h-full w-full flex-col items-center justify-center gap-2 text-white"
                      style={{
                        background: `linear-gradient(135deg, ${pkg.accentColor || '#2563EB'} 0%, #101828 100%)`,
                      }}
                    >
                      <Package className="h-10 w-10 opacity-90" />
                      <span className="font-mono text-xs tracking-wider opacity-80">{pkg.code}</span>
                    </div>
                  ) : (
                    <img
                      src={img}
                      alt={pkg.title}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenImages((b) => ({ ...b, [pkg.id]: true }))}
                      className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
                    />
                  )}
                </div>

                {/* Body */}
                <div className="flex flex-1 flex-col p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-mono text-xs text-slate-400">
                        {pkg.code}
                        {pkg.subtitle ? ` · ${pkg.subtitle}` : ''}
                      </p>
                      <h3 className="mt-1 font-display text-xl font-bold text-[#101828] dark:text-white leading-snug">
                        {pkg.title}
                      </h3>
                    </div>
                    <StatusText status={pkg.isActive ? 'Active' : 'Inactive'} />
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {pkg.description}
                  </p>

                  {/* Pricing row */}
                  <div className="mt-5 flex flex-wrap items-baseline justify-between gap-3 border-y border-slate-100 py-4 dark:border-slate-800">
                    <div>
                      {pkg.price !== null && pkg.price !== undefined && Number(pkg.price) > 0 ? (
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-display text-2xl font-bold text-[#101828] dark:text-white tabular-nums">
                            {formatCurrency(pkg.price, currency)}
                          </span>
                          <span className="text-xs text-slate-500">/ {pkg.billingCycle}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openEdit(pkg)}
                          className="text-sm font-medium text-blue-600 hover:underline cursor-pointer"
                        >
                          Définir le tarif commercial
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {pkg.duration}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="h-3.5 w-3.5" />
                        {pkg.clientCount ?? 0} client{(pkg.clientCount ?? 0) > 1 ? 's' : ''}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <FolderKanban className="h-3.5 w-3.5" />
                        {pkg.projectCount ?? 0} projet{(pkg.projectCount ?? 0) > 1 ? 's' : ''}
                      </span>
                    </div>
                  </div>

                  {/* Features list */}
                  <ul className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[13px] text-slate-600 dark:text-slate-300">
                    {(pkg.features ?? []).map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Actions footer */}
                  <div className="mt-auto pt-6 flex flex-wrap items-center justify-between gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setQuickCreateMode('client');
                        setActiveRoute('clients');
                      }}
                    >
                      Attribuer à un client
                    </Button>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggle(pkg)}
                        title={pkg.isActive ? 'Désactiver le pack' : 'Activer le pack'}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {pkg.isActive ? 'Désactiver' : 'Activer'}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEdit(pkg)}>
                        <Pencil className="h-3.5 w-3.5" />
                        Modifier
                      </Button>
                      <button
                        type="button"
                        onClick={() => setDeleting(pkg)}
                        title="Supprimer"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Package Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Modifier ${editing.code}` : 'Nouveau pack de service'}
        description="Ajustez le tarif, la durée et la liste des prestations incluses."
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Code du pack" hint="Ex. PACK-05 (auto si vide)">
              <Input
                value={form.code}
                disabled={Boolean(editing)}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))}
                placeholder="PACK-05"
              />
            </Field>
            <Field label="Sous-titre">
              <Input
                value={form.subtitle}
                onChange={(e) => setForm((f) => ({ ...f, subtitle: e.target.value }))}
                placeholder="Ex. Growth Strategy"
              />
            </Field>
          </div>
          <Field label="Titre du service" required>
            <Input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              required
            />
          </Field>
          <Field label="Description" required>
            <Textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Field label={`Tarif (${currency})`} hint="Laisser vide si sur devis">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                placeholder="Sur devis"
              />
            </Field>
            <Field label="Cycle de facturation">
              <Select
                value={form.billingCycle}
                onChange={(e) => setForm((f) => ({ ...f, billingCycle: e.target.value }))}
              >
                <option value="Mensuel">Mensuel</option>
                <option value="Trimestriel">Trimestriel</option>
                <option value="Annuel">Annuel</option>
                <option value="Forfait projet">Forfait projet</option>
              </Select>
            </Field>
            <Field label="Durée / délai">
              <Input
                value={form.duration}
                onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))}
                placeholder="Ex. 4 à 8 semaines"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <Field label="Couleur d’accent">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.accentColor}
                  onChange={(e) => setForm((f) => ({ ...f, accentColor: e.target.value }))}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                />
                <Input
                  value={form.accentColor}
                  onChange={(e) => setForm((f) => ({ ...f, accentColor: e.target.value }))}
                  className="font-mono"
                />
              </div>
            </Field>
            <label className="mt-5 flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              Pack actif et disponible à la vente
            </label>
          </div>

          {/* Dynamic Features */}
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
              Prestations incluses ({form.features.length})
            </label>
            <div className="flex gap-2">
              <Input
                value={newFeature}
                onChange={(e) => setNewFeature(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addFeature();
                  }
                }}
                placeholder="Ajouter une fonctionnalité..."
              />
              <Button type="button" variant="outline" onClick={addFeature}>
                Ajouter
              </Button>
            </div>
            <div className="max-h-44 overflow-y-auto space-y-1.5 pt-1">
              {form.features.map((feat, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-1.5 text-sm dark:border-slate-800 dark:bg-slate-950"
                >
                  <span className="text-slate-700 dark:text-slate-200">{feat}</span>
                  <button
                    type="button"
                    onClick={() => removeFeature(idx)}
                    className="text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Annuler
            </Button>
            <Button type="submit" loading={busy}>
              Enregistrer
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
        loading={busy}
        title="Supprimer ce pack"
        message={
          deleting
            ? `Supprimer le pack « ${deleting.title} » ? Les clients déjà associés resteront enregistrés.`
            : ''
        }
      />
    </div>
  );
}
