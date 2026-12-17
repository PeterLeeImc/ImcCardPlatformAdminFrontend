import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Form, Input, message } from 'antd'
import { apiClient, setOperatingDispatchCase } from '../api/client'
import { loadAdminConfig } from '../api/config'

interface LoginFormValues {
  employeenum: string
  password: string
  captchaAnswer: string
}

interface LoginResponse {
  token: string
  employeenum: string
  chname: string
  mustChangePassword: boolean
  operatingCompanyId: number | null
  operatingCompanyName: string | null
  operatingDispatchCaseId: number | null
  operatingDispatchCaseCompanyId: number | null
  operatingDispatchCaseLabel: string | null
  role: string | null
}

export default function Login() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [captchaImage, setCaptchaImage] = useState('')
  const [captchaToken, setCaptchaToken] = useState('')
  const [form] = Form.useForm<LoginFormValues>()

  const refreshCaptcha = async () => {
    try {
      const res = await apiClient.get('/auth/captcha')
      setCaptchaImage(res.data.image)
      setCaptchaToken(res.data.captchaToken)
    } catch {
      message.error('驗證碼載入失敗，請重新整理頁面')
    }
  }

  useEffect(() => {
    refreshCaptcha()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const doLogin = async (values: LoginFormValues, confirmed: boolean) => {
    // loginAs: 'manager'讓後端跳過Employee查詢直接查Manager，避免帳號字串剛好跟RWD員工端某個
    // Employee帳號相同時，被誤判成員工登入(看到的症狀是登入成功但角色/權限完全不對，見AuthController.login())。
    const res = await apiClient.post<LoginResponse>('/auth/login', {
      ...values,
      captchaToken,
      confirmed,
      loginAs: 'manager',
    })
    localStorage.setItem('platformToken', res.data.token)
    localStorage.setItem('platformAccount', res.data.employeenum)
    localStorage.setItem('platformChname', res.data.chname)
    localStorage.setItem('platformMustChangePassword', String(res.data.mustChangePassword))
    if (res.data.role) {
      localStorage.setItem('platformRole', res.data.role)
    } else {
      localStorage.removeItem('platformRole')
    }
    if (res.data.operatingCompanyId != null && res.data.operatingCompanyName != null) {
      localStorage.setItem('platformOperatingCompanyId', String(res.data.operatingCompanyId))
      localStorage.setItem('platformOperatingCompanyName', res.data.operatingCompanyName)
    } else {
      localStorage.removeItem('platformOperatingCompanyId')
      localStorage.removeItem('platformOperatingCompanyName')
    }
    setOperatingDispatchCase(
      res.data.operatingDispatchCaseId,
      res.data.operatingDispatchCaseCompanyId,
      res.data.operatingDispatchCaseLabel,
    )
    loadAdminConfig()
    navigate(res.data.mustChangePassword ? '/change-password' : '/')
  }

  const onFinish = async (values: LoginFormValues) => {
    setLoading(true)
    try {
      await doLogin(values, false)
    } catch (err) {
      const axiosErr = err as { response?: { status: number; data?: string } }
      if (axiosErr.response?.status === 409 && axiosErr.response.data === 'DUPLICATE_SESSION') {
        // 不再跳確認框，直接把舊的登入登出並繼續這次登入，比照使用者要求的行為。
        try {
          await doLogin(values, true)
        } catch (err2) {
          const axiosErr2 = err2 as { response?: { data?: string } }
          message.error(axiosErr2.response?.data ?? '登入失敗')
          refreshCaptcha()
        }
        return
      }
      message.error(axiosErr.response?.data ?? '登入失敗')
      refreshCaptcha()
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5f6f8' }}>
      <div style={{ width: 380, background: '#fff', borderRadius: 12, padding: 32, boxShadow: '0 1px 8px rgba(0,0,0,0.08)' }}>
        <h2 style={{ textAlign: 'center', marginTop: 0, marginBottom: 24 }}>DL派遣打卡系統管理端</h2>
        <Form form={form} layout="vertical" onFinish={onFinish}>
          <Form.Item name="employeenum" label="帳號" rules={[{ required: true, message: '請輸入帳號' }]}>
            <Input placeholder="帳號" autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="密碼" rules={[{ required: true, message: '請輸入密碼' }]}>
            <Input.Password placeholder="密碼" autoComplete="current-password" />
          </Form.Item>
          <Form.Item name="captchaAnswer" label="驗證碼" rules={[{ required: true, message: '請輸入驗證碼' }]}>
            <Input placeholder="請輸入圖片中的驗證碼" />
          </Form.Item>
          {captchaImage && (
            <div style={{ marginTop: -12, marginBottom: 24 }}>
              <img
                src={captchaImage}
                alt="驗證碼"
                title="看不清楚？點一下換一張"
                style={{ height: 40, cursor: 'pointer' }}
                onClick={refreshCaptcha}
              />
            </div>
          )}
          <Form.Item style={{ marginBottom: 0 }}>
            <Button block type="primary" htmlType="submit" size="large" loading={loading}>
              登入
            </Button>
          </Form.Item>
        </Form>
        <div style={{ textAlign: 'center', fontSize: 12, color: '#999', marginTop: 16 }}>
          忘記密碼請聯繫系統管理者協助重設
        </div>
      </div>
    </div>
  )
}
