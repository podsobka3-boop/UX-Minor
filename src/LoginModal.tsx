import { useEffect, useRef, useState } from 'react';
import { Button, Form, Input, Modal, Typography } from 'antd';
import { User, hashPassword, uid } from './storage';
import { GoogleProfile, googleEnabled, renderGoogleButton } from './google';

interface Props {
  open: boolean;
  users: User[];
  onCancel: () => void;
  onLogin: (u: User, isNew: boolean) => void;
}

const MODAL_WIDTH = 380;
const BODY_WIDTH = MODAL_WIDTH - 48; // ширина содержимого окна без отступов

// Вход без сервера: по имени и паролю (mock) или через Google.
// Нового пользователя создаём при первом входе.
export default function LoginModal({ open, users, onCancel, onLogin }: Props) {
  const [form] = Form.useForm();
  const [error, setError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const googleRef = useRef<HTMLDivElement>(null);
  const usersRef = useRef(users);
  usersRef.current = users;

  const submit = async ({ name, password }: { name: string; password: string }) => {
    setError(null);
    const hash = await hashPassword(password);
    const existing = users.find((u) => u.provider !== 'google' && u.name.toLowerCase() === name.trim().toLowerCase());
    if (existing) {
      if (existing.passwordHash !== hash) return setError('Неверный пароль');
      onLogin(existing, false);
    } else {
      onLogin({ id: uid(), name: name.trim(), passwordHash: hash, createdAt: Date.now(), provider: 'password' }, true);
    }
    form.resetFields();
  };

  const onGoogle = (p: GoogleProfile) => {
    const id = `google-${p.sub}`;
    const existing = usersRef.current.find((u) => u.id === id);
    if (existing) onLogin(existing, false);
    else onLogin({ id, name: p.name, email: p.email, passwordHash: '', createdAt: Date.now(), provider: 'google' }, true);
  };
  const onGoogleRef = useRef(onGoogle);
  onGoogleRef.current = onGoogle;

  // Кнопка Google рисуется скриптом Google после открытия окна.
  useEffect(() => {
    if (!open || !googleEnabled) return;
    const t = setTimeout(() => {
      if (!googleRef.current) return;
      renderGoogleButton(googleRef.current, BODY_WIDTH, (p) => onGoogleRef.current(p))
        .then(() => setGoogleError(null))
        .catch(() => setGoogleError('Не удалось загрузить вход через Google. Проверь интернет.'));
    }, 0);
    return () => clearTimeout(t);
  }, [open]);

  return (
    <Modal open={open} title="ВХОД" width={MODAL_WIDTH} footer={null} onCancel={onCancel} destroyOnHidden>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Можно и без входа. Если имени ещё нет, создам аккаунт. У каждого аккаунта своя история.
      </Typography.Text>

      {googleEnabled && (
        <>
          <div className="google-slot" ref={googleRef} />
          {googleError && <Typography.Text type="danger" style={{ fontSize: 12 }}>{googleError}</Typography.Text>}
          <div className="or"><span>или по имени</span></div>
        </>
      )}

      <Form form={form} layout="vertical" onFinish={submit} style={{ marginTop: googleEnabled ? 0 : 16 }} requiredMark={false}>
        <Form.Item name="name" label="Имя" rules={[{ required: true, whitespace: true, message: 'Введи имя' }]}>
          <Input autoFocus />
        </Form.Item>
        <Form.Item
          name="password"
          label="Пароль"
          rules={[{ required: true, message: 'Введи пароль' }]}
          validateStatus={error ? 'error' : undefined}
          help={error ?? undefined}
        >
          <Input.Password />
        </Form.Item>
        <Button color="default" variant="solid" size="large" htmlType="submit" block className="cta">Войти ↗</Button>
      </Form>
    </Modal>
  );
}
