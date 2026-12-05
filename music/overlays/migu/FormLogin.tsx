import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OnlineProviderError } from '../../../types/onlineMusic';
import type { OnlineProviderId, ProviderLoginFormField } from '../../../types/onlineMusic';
import type { LibraryLoginCompletion } from '../../../library/core/account/account.contract';
import { omni } from '../../../services/onlineMusic/omni';
import { Button } from '../../modal/settings/kit/Button';
import { TextField } from '../../modal/settings/kit/TextField';

// src/components/login/window/FormLogin.tsx
// 通用表单式登录：按 provider 声明的 ProviderLoginForm（omni.getLoginForm）渲染字段，
// 提交走账户 controller 的完整链路（submitFormLogin：provider 提交 → 读账号 → activate-after-login → 报完成）。
// 表单可声明多种登录方式（methods，如短信/账密页签）与字段动作（如「获取验证码」按钮）；
// 不声明时就是原来的单表单。提交是异步的：提交期间用户换了平台/关了窗，组件卸载，晚到的回调不再执行（mounted 检查）。
// 错误按 OnlineProviderError.code 走 i18n（form.errorKeys）；provider 若在错误上带了 coreCode
// （平台自己的错误码，如限频/风控），先按「方式:coreCode」「coreCode」「方式:code」「code」依次找文案。
export const FormLogin: React.FC<{
    providerId: OnlineProviderId;
    onSubmitForm: (values: Record<string, string>) => Promise<LibraryLoginCompletion>;
}> = ({ providerId, onSubmitForm }) => {
    const { t } = useTranslation();
    const form = omni.getLoginForm(providerId);
    const [values, setValues] = useState<Record<string, string>>({});
    const [busy, setBusy] = useState(false);
    const [errorKey, setErrorKey] = useState<string | null>(null);
    const [infoKey, setInfoKey] = useState<string | null>(null);
    const [methodId, setMethodId] = useState<string | null>(null);
    const [actionBusy, setActionBusy] = useState<string | null>(null);
    const [cooldowns, setCooldowns] = useState<Record<string, number>>({});
    // 提交是异步的：提交期间换了平台、关了窗，组件卸载，晚到的回调不再执行（否则会关掉别人的窗口）。
    const mounted = useRef(true);
    useEffect(() => () => { mounted.current = false; }, []);
    // 字段动作的倒计时（如发验证码后的 60 秒）：到点自己停。
    const hasCooldown = Object.values(cooldowns).some(until => until > Date.now());
    useEffect(() => {
        if (!hasCooldown) return;
        const timer = window.setInterval(() => {
            setCooldowns(prev => {
                const next = Object.fromEntries(Object.entries(prev).filter(([, until]) => until > Date.now()));
                return Object.keys(next).length === Object.keys(prev).length ? { ...prev } : next;
            });
        }, 500);
        return () => window.clearInterval(timer);
    }, [hasCooldown]);

    if (!form) return null;

    const methods = form.methods?.length ? form.methods : null;
    const activeMethod = methods ? (methods.find(method => method.id === methodId) ?? methods[0]) : null;
    const fields = activeMethod?.fields ?? form.fields;
    const noteKey = activeMethod?.noteKey ?? form.noteKey;
    const submitLabelKey = activeMethod?.submitLabelKey ?? form.submitLabelKey;
    const submitLabel = activeMethod?.submitLabel ?? form.submitLabel;

    const errorKeyFor = (caught: unknown): string => {
        const code = caught instanceof OnlineProviderError ? caught.code : null;
        const coreCode = caught && typeof caught === 'object' && 'coreCode' in caught
            ? String((caught as { coreCode?: unknown }).coreCode || '') : '';
        const candidates = [
            activeMethod && coreCode ? `${activeMethod.id}:${coreCode}` : '',
            coreCode,
            activeMethod && code ? `${activeMethod.id}:${code}` : '',
            code || '',
        ];
        for (const candidate of candidates) {
            if (candidate && form.errorKeys?.[candidate]) return form.errorKeys[candidate];
        }
        return 'login.formErrorUnknown';
    };

    const canSubmit = !busy && fields.every(field => !field.required || Boolean((values[field.key] ?? '').trim()));

    const setFieldValue = (field: ProviderLoginFormField, value: string) => {
        let next = field.digitsOnly ? value.replace(/\D/g, '') : value;
        if (field.maxLength) next = next.slice(0, field.maxLength);
        setValues(prev => ({ ...prev, [field.key]: next }));
    };

    const runAction = async (field: ProviderLoginFormField) => {
        const action = field.action;
        if (!action || !form.runFieldAction || actionBusy || busy) return;
        setActionBusy(action.id);
        setErrorKey(null);
        setInfoKey(null);
        try {
            const result = await form.runFieldAction(action.id, values);
            if (!mounted.current) return;
            if (result?.messageKey) setInfoKey(result.messageKey);
            if (result?.cooldownSeconds) {
                setCooldowns(prev => ({ ...prev, [action.id]: Date.now() + result.cooldownSeconds! * 1000 }));
            }
        } catch (caught) {
            console.warn('[FormLogin] field action failed:', caught);
            if (!mounted.current) return;
            setErrorKey(errorKeyFor(caught));
            const retryAfterMs = caught instanceof OnlineProviderError ? caught.retryAfterMs : undefined;
            if (retryAfterMs) {
                setCooldowns(prev => ({ ...prev, [action.id]: Date.now() + retryAfterMs }));
            }
        } finally {
            if (mounted.current) setActionBusy(null);
        }
    };

    const submit = async () => {
        if (!canSubmit) return;
        setBusy(true);
        setErrorKey(null);
        setInfoKey(null);
        try {
            const completion = await onSubmitForm(activeMethod ? { ...values, method: activeMethod.id } : values);
            if (!mounted.current) return; // 提交期间用户换走了：不再动界面。
            // 登录成功但读账号失败（token 已存、账号没读到）：窗口留着，显示提示，不静默。
            if (completion.outcome === 'refresh-failed') {
                setErrorKey('login.formLoggedInRefreshFailed');
                return;
            }
            // completed / activation-declined：controller 已报完成，登录窗口按结局放动画/关窗。
        } catch (caught) {
            console.warn('[FormLogin] login failed:', caught);
            if (!mounted.current) return;
            // 界面按错误 code 走 i18n；没有对应项的 code 显示通用失败文案（兜底，不静默）。
            setErrorKey(errorKeyFor(caught));
        } finally {
            if (mounted.current) setBusy(false);
        }
    };

    const cooldownSeconds = (actionId: string): number => {
        const until = cooldowns[actionId];
        return until ? Math.max(0, Math.ceil((until - Date.now()) / 1000)) : 0;
    };

    return (
        <div className="w-full max-w-[360px] px-0.5 py-1.5 pb-2.5">
            {methods && (
                <div className="mb-1 flex rounded-lg bg-[var(--st-fill)] p-0.5" role="tablist">
                    {methods.map(method => {
                        const active = method.id === activeMethod?.id;
                        return (
                            <button
                                key={method.id}
                                type="button"
                                role="tab"
                                aria-selected={active}
                                disabled={busy}
                                onClick={() => { setMethodId(method.id); setErrorKey(null); setInfoKey(null); }}
                                className={`st-t-fast h-8 flex-1 rounded-md text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${active
                                    ? 'bg-[var(--st-accent)] font-semibold text-[color:var(--st-on-accent)]'
                                    : 'text-[color:var(--st-t2)] enabled:hover:text-[color:var(--st-t1)]'}`}
                            >
                                {method.labelKey ? t(method.labelKey) : (method.label ?? method.id)}
                            </button>
                        );
                    })}
                </div>
            )}
            {noteKey && <div className="text-[13px] leading-relaxed text-[color:var(--st-t2)]">{t(noteKey)}</div>}
            {fields.map(field => {
                const action = field.action;
                const seconds = action ? cooldownSeconds(action.id) : 0;
                return (
                    <label key={field.key} className="mt-3.5 block text-[13px] text-[color:var(--st-t2)]">
                        {field.labelKey ? t(field.labelKey) : (field.label ?? field.key)}
                        <div className="mt-2 flex items-center gap-2">
                            <TextField
                                type={field.type === 'text' ? undefined : field.type}
                                value={values[field.key] ?? ''}
                                onChange={value => setFieldValue(field, value)}
                                placeholder={field.placeholderKey ? t(field.placeholderKey) : field.placeholder}
                                disabled={busy}
                            />
                            {action && form.runFieldAction && (
                                <Button
                                    disabled={busy || actionBusy !== null || seconds > 0 || !(values[field.key] ?? '').trim()}
                                    onClick={() => void runAction(field)}
                                >
                                    {actionBusy === action.id
                                        ? t('home.loginMethodPending')
                                        : seconds > 0
                                            ? t('login.retryIn', { seconds })
                                            : (action.labelKey ? t(action.labelKey) : (action.label ?? action.id))}
                                </Button>
                            )}
                        </div>
                    </label>
                );
            })}
            {infoKey && (
                <div className="mt-3 rounded-lg border border-[color:var(--st-accent)]/50 bg-[color-mix(in_srgb,var(--st-accent)_13%,transparent)] px-3 py-2 text-[13px] font-semibold leading-relaxed text-[color:var(--st-t1)] break-all">
                    {t(infoKey)}
                </div>
            )}
            {errorKey && (
                <div className="mt-3 rounded-lg border border-[color:var(--st-err)]/50 bg-[color-mix(in_srgb,var(--st-err)_13%,transparent)] px-3 py-2 text-[13px] font-semibold leading-relaxed text-[color:var(--st-err)] break-all">
                    {t(errorKey)}
                </div>
            )}
            <div className="mt-4">
                <Button
                    variant="primary"
                    disabled={!canSubmit}
                    onClick={() => void submit()}
                >
                    {busy ? t('home.loginMethodPending') : (submitLabelKey ? t(submitLabelKey) : (submitLabel ?? t('login.submit')))}
                </Button>
            </div>
        </div>
    );
};

export default FormLogin;
