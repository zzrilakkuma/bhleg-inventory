/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createBrowserClient } from '@supabase/ssr';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import toast, { Toaster } from 'react-hot-toast';
import { DURATION, EASE_IN, EASE_OUT } from '@/lib/motion';
import { clearViewCache } from '@/lib/view-cache';

// Initialize Supabase client
const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// 記住上次用哪種方式登入（只存在這支手機／瀏覽器），下次在那個選項旁標「上次使用」。
type LoginMethod = 'password' | 'google';
const LAST_LOGIN_KEY = 'bhleg:last-login';
// 換人登入時把上一個人的畫面暫存清掉
const rememberLogin = (m: LoginMethod) => { clearViewCache(); try { localStorage.setItem(LAST_LOGIN_KEY, m); } catch {} };
const oauth = (provider: 'google') => {
  rememberLogin(provider);
  supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/auth/callback` } });
};
const readLastLogin = (): LoginMethod | null => {
  try {
    const v = localStorage.getItem(LAST_LOGIN_KEY);
    return v === 'password' || v === 'google' ? v : null;
  } catch { return null; }
};
const LastUsed = () => <span className="ml-2 text-[11px] text-on-surface-variant border border-outline-variant px-1.5 py-0.5 align-middle">上次使用</span>;

// --- Reusable Safe Word Input Component with Peek ---
const SafeWordInput = ({ value, onChange, required, autoComplete = "new-password", onKeyDown }: { value: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, required: boolean, autoComplete?: string, onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void }) => {
  const [isPeeking, setIsPeeking] = useState(false);

  return (
    <div className="relative w-full">
      <input
        type={isPeeking ? 'text' : 'password'}
        placeholder="你的密碼："
        value={value}
        onChange={onChange}
        onKeyDown={onKeyDown}
        className="field pr-12"
        autoComplete={autoComplete}
        required={required}
      />
      <button
        type="button"
        onMouseDown={() => setIsPeeking(true)}
        onMouseUp={() => setIsPeeking(false)}
        onMouseLeave={() => setIsPeeking(false)}
        onTouchStart={() => setIsPeeking(true)}
        onTouchEnd={() => setIsPeeking(false)}
        className="absolute inset-y-0 right-0 flex items-center justify-center h-full w-12 text-on-surface-variant hover:text-on-surface transition-colors"
        aria-label="顯示密碼"
      >
        {isPeeking ? (
           <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.243 4.243L6.228 6.228" />
          </svg>
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6">
            <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
          </svg>
        )}
      </button>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const [isRegistering, setIsRegistering] = useState(false);
  const lastLogin = useSyncExternalStore(() => () => {}, readLastLogin, () => null);
  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState(1);
  
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [safeWord, setSafeWord] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // 先把登入用的 edge function 暖起來：冷啟動要多等 1 秒以上，趁使用者打字時付掉。失敗不影響登入。
  useEffect(() => {
    supabase.functions
      .invoke('login-with-name', {
        body: { action: 'warm' },
        headers: { 'Authorization': `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}` },
      })
      .catch(() => {});
  }, []);

  const slideVariants = {
    // 只淡入淡出，不位移（direction 仍保留給 custom，不再影響位置）
    hidden: { opacity: 0 },
    visible: { opacity: 1, transition: { duration: DURATION.slow, ease: EASE_OUT } },
    exit: { opacity: 0, transition: { duration: DURATION.fast, ease: EASE_IN } },
  };

  const handleStepChange = (newStep: number) => {
    setDirection(newStep > step ? 1 : -1);
    setStep(newStep);
  }

  const handleNext = async () => {
    if (step === 0) {
      if (isRegistering) {
        if (!/^\S+@\S+\.\S+$/.test(email)) {
          toast.error('請輸入有效的 Email');
          return;
        }

        // --- EMAIL DUPLICATION CHECK ---
        setIsLoading(true);
        const { data, error } = await supabase.functions.invoke('login-with-name', {
          body: { action: 'check-email', email },
          headers: { 'Authorization': `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}` }
        });
        setIsLoading(false);

        if (error || data.error) {
          toast.error('無法驗證 Email');
          return;
        }
        if (data.exists) {
          toast.error('此 Email 已經被註冊');
          return;
        }
      } else {
        if (name.trim().length < 3) {
          toast.error('身份名稱長度至少需要 3 個字元');
          return;
        }
      }
    }

    if (step === 1 && isRegistering && name.trim().length < 3) {
      toast.error('身份名稱長度至少需要 3 個字元');
      return;
    }

    handleStepChange(step + 1);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();

      // 在最後一步才送出表單
      if ((step === 1 && !isRegistering) || (step === 2 && isRegistering)) {
        handleSubmit(e as any);
      } else {
        // 其他步驟按 Enter 等於按「下一步」
        handleNext();
      }
    }
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (safeWord.length < 6) {
      toast.error('密碼長度至少需要 6 個字元');
      return;
    }
    setIsLoading(true);

    if (isRegistering) {
      const { error } = await supabase.auth.signUp({
        email,
        password: safeWord,
        options: { data: { name } },
      });

      if (error) {
        if (error.message.includes('unique constraint') && error.message.includes('profiles_name_key')) {
          toast.error(`身份名稱 "${name}" 已經被使用`);
        } else {
          toast.error(error.message);
        }
      } else {
        toast.success('註冊成功！您現在可以登入了。');
        setStep(0);
        setIsRegistering(false);
      }
    } else {
      const { data, error } = await supabase.functions.invoke('login-with-name', {
        body: { action: 'login', name, safeWord },
        headers: { 'Authorization': `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY}` }
      });

      if (error || data.error) {
        toast.error('名稱或密碼錯誤');
      } else {
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
        if (sessionError) {
          toast.error('登入時發生錯誤');
        } else {
          toast.success(`歡迎回來，${name}`);
          rememberLogin('password');
          // 已綁成員直接回首頁；還沒綁的才去選人頁（不讓已綁定的人看到選人頁閃一下）
          const { data: mine } = await supabase.rpc('my_fund_member');
          window.location.href = mine ? '/' : '/welcome';
        }
      }
    }
    setIsLoading(false);
  };

  return (
    <>
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: 'var(--md-sys-color-surface-container-high)',
            color: 'var(--md-sys-color-on-surface)',
            border: '1px solid var(--md-sys-color-outline)',
            borderRadius: 0,
          },
        }}
      />
      <div className="flex min-h-screen flex-col items-center justify-center px-5 md:px-6 py-12 bg-surface text-on-surface">
        <main className="w-full max-w-[480px] flex flex-col gap-8">
          {/* 星印置中：家徽、巢穴、英文副標；表單不加框。螢幕矮（鍵盤彈出）時家徽縮小 */}
          <header className="flex flex-col items-center text-center">
            <img src="/seal.png" alt="" aria-hidden="true"
              className="w-28 h-28 [@media(max-height:640px)]:w-16 [@media(max-height:640px)]:h-16 transition-[width,height] duration-150" />
            <h1 className="font-brand font-bold text-[32px] leading-10 tracking-[0.3em] indent-[0.3em] text-on-surface mt-5">巢穴</h1>
            <p className="caps mt-2">The Lair · House of Bhleg</p>
          </header>

          {!isRegistering && lastLogin === 'password' && (
            <p className="-mb-4 text-center text-xs text-on-surface-variant">上次用名稱＋密碼登入</p>
          )}
          <form onSubmit={handleSubmit} className="relative overflow-hidden" style={{ minHeight: '200px'}}>
            <AnimatePresence initial={false} custom={direction}>
                {step === 0 && (
                  <motion.div key={0} custom={direction} variants={slideVariants} initial="hidden" animate="visible" exit="exit" className="absolute w-full space-y-6">
                      {isRegistering ? (
                          <input type="email" placeholder="你的 Email：" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={handleKeyDown} className="field" autoComplete="off" required />
                      ) : (
                          <input type="text" placeholder="你的名稱：" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={handleKeyDown} className="field" autoComplete="off" required />
                      )}
                      
                      <div className="flex flex-col space-y-4">
                        <button type="button" disabled={isLoading} onClick={() => handleNext()} className="btn-primary w-full">
                          {isLoading ? '確認中…' : '下一步'}
                        </button>
                      </div>
                  </motion.div>
                )}

                {step === 1 && (
                     <motion.div key={1} custom={direction} variants={slideVariants} initial="hidden" animate="visible" exit="exit" className="absolute w-full space-y-6">
                        {isRegistering ? (
                            <input type="text" placeholder="你的名稱：" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={handleKeyDown} className="field" autoComplete="off" required />
                        ) : (
                            <SafeWordInput value={safeWord} onChange={(e) => setSafeWord(e.target.value)} onKeyDown={handleKeyDown} required />
                        )}

                        <div className="flex flex-col space-y-4">
                            {isRegistering ? (
                                <button type="button" onClick={() => handleNext()} className="btn-primary w-full">
                                  下一步
                                </button>
                            ) : (
                               <button type="submit" disabled={isLoading} className="btn-primary w-full">
                                  {isLoading ? '登入中…' : '登入'}
                                </button>
                            )}
                            
                            <div className="text-center">
                              <button type="button" onClick={() => handleStepChange(step - 1)} className="text-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface transition-colors py-2">
                                上一步
                              </button>
                            </div>
                        </div>
                    </motion.div>
                )}

                {step === 2 && isRegistering && (
                     <motion.div key={2} custom={direction} variants={slideVariants} initial="hidden" animate="visible" exit="exit" className="absolute w-full space-y-6">
                        <SafeWordInput value={safeWord} onChange={(e) => setSafeWord(e.target.value)} onKeyDown={handleKeyDown} required />
                        
                        <div className="flex flex-col space-y-4">
                             <button type="submit" disabled={isLoading} className="btn-primary w-full">
                                {isLoading ? '建立中…' : '註冊'}
                              </button>
                              
                              <div className="text-center">
                                <button type="button" onClick={() => handleStepChange(step - 1)} className="text-sm text-on-surface-variant underline underline-offset-4 hover:text-on-surface transition-colors py-2">
                                  上一步
                                </button>
                              </div>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
          </form>

          {!isRegistering && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-3 text-xs text-on-surface-variant">
                <span className="h-px flex-1 bg-outline-variant" />或<span className="h-px flex-1 bg-outline-variant" />
              </div>
              <button type="button" className="btn-secondary w-full" onClick={() => oauth('google')}>
                用 Google 登入{lastLogin === 'google' && <LastUsed />}
              </button>
            </div>
          )}

          <div className="text-center text-sm text-on-surface-variant">
            {isRegistering ? (
              <>
                已經有身份？{' '}
                <button onClick={() => { setIsRegistering(false); setStep(0); }} className="text-on-surface underline underline-offset-4">直接登入</button>
              </>
            ) : (
              <>
                還沒有身份？{' '}
                <button onClick={() => { setIsRegistering(true); setStep(0); }} className="text-on-surface underline underline-offset-4">立即註冊</button>
              </>
            )}
          </div>
        </main>
      </div>
    </>
  );
}