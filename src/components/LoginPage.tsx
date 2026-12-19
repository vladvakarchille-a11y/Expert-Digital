import { useState } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, ArrowRight, AlertCircle } from 'lucide-react';
import { useApp } from '../context/AppContext.tsx';
import { BrandLogo } from './ui/BrandLogo.tsx';
import { Button } from './ui/primitives.tsx';

export function LoginPage() {
  const { loginWithGoogle, authError, authLoading, firebaseUser, handleLogout } = useApp();
  const [imgError, setImgError] = useState(false);

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F8FAFC] dark:bg-[#0B1120]">
      {/* Left architectural showcase */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-7 flex-col justify-between overflow-hidden bg-[#101828] p-12 text-white">
        {!imgError && (
          <img
            src="/src/assets/images/login_workspace_1797690904725.jpg"
            alt="Siège Expert Digital"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-55"
          />
        )}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#101828] via-[#101828]/70 to-[#101828]/45"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <BrandLogo inverted companyName="Expert Digital" />
        </div>

        <div className="relative z-10 max-w-xl space-y-5">
          <h1
            className="font-display text-4xl xl:text-[42px] font-bold leading-[1.12] tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Pilotez votre agence digitale depuis un espace unifié.
          </h1>
          <p className="text-[15px] leading-relaxed text-slate-300 max-w-md">
            Centralisez la gestion de vos équipes, vos comptes clients, vos packs de services, vos projets et vos rapports financiers en temps réel.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-2 text-xs text-slate-300">
            <span>Social Media</span>
            <span aria-hidden="true">·</span>
            <span>Sites Web & E-commerce</span>
            <span aria-hidden="true">·</span>
            <span>SEO</span>
            <span aria-hidden="true">·</span>
            <span>SEA</span>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-blue-400 shrink-0" />
          <span>Accès multi-utilisateurs sécurisé (Administrateur · Gestionnaire · Employé)</span>
        </div>
      </div>

      {/* Right login card */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-12 sm:px-12 lg:px-16">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto w-full max-w-sm"
        >
          <div className="mb-10 lg:hidden">
            <BrandLogo companyName="Expert Digital" />
          </div>

          <div className="space-y-2">
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#101828] dark:text-white">
              Connexion à votre espace
            </h2>
            <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Authentifiez-vous avec votre compte Google autorisé par l’administrateur pour accéder à vos modules.
            </p>
          </div>

          {authError && (
            <div className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p>{authError}</p>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="text-xs font-medium underline hover:no-underline cursor-pointer"
                  >
                    Changer de compte
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-8 space-y-4">
            <Button
              size="lg"
              variant="secondary"
              loading={authLoading}
              onClick={loginWithGoogle}
              className="w-full h-11 justify-center gap-3"
            >
              <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 shrink-0" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continuer avec Google</span>
              <ArrowRight className="h-4 w-4 ml-auto opacity-70" />
            </Button>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-2">
              Toutes les données sont chiffrées et stockées de façon persistante dans PostgreSQL.
            </p>
          </div>

          <div className="mt-12 border-t border-slate-200 pt-6 text-xs text-slate-400 dark:border-slate-800">
            © {new Date().getFullYear()} Expert Digital. Tous droits réservés.
          </div>
        </motion.div>
      </div>
    </div>
  );
}
