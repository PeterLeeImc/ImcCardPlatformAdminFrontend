import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Button, Form, Input, InputNumber, Layout, Radio, Select, Space, Spin, message } from 'antd'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { apiClient } from '../api/client'
import type { CompanyCreateRequest, CompanyDetail, CompanyUpdateRequest, CustomerLookupResult } from '../types'
import { PUNCH_METHOD_OPTIONS } from '../types'
import { formatDateTime } from '../utils/formatDateTime'
import { shortenAddressCandidates } from '../utils/shortenAddressCandidates'
import { reverseGeocode } from '../utils/reverseGeocode'
import PageHeader from '../components/PageHeader'

const DEFAULT_CENTER: [number, number] = [23.9739, 120.9797] // 台灣中心點，還沒有座標時的預設地圖中心

function dotIcon(color: string) {
  return L.divIcon({
    className: '',
    html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 4px rgba(0,0,0,0.5);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  })
}
const savedIcon = dotIcon('#1677ff')
const pendingIcon = dotIcon('#ff4d4f')

/**
 * Google 地圖取得座標的小圖說明：純 SVG(不依賴外部圖檔，避免打包路徑失效)，畫出對地點按右鍵後
 * 跳出的選單，最上面那一列就是經緯度，點一下會複製，再貼回上面的欄位。
 */
function GoogleMapHint() {
  return (
    <div
      style={{
        marginTop: 8,
        padding: 12,
        background: '#fafafa',
        border: '1px solid #eee',
        borderRadius: 6,
        display: 'flex',
        gap: 16,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <svg width="220" height="150" viewBox="0 0 220 150" style={{ flexShrink: 0 }}>
        <rect x="0" y="0" width="220" height="150" rx="4" fill="#e8ede9" />
        <path d="M0 95 L60 70 L120 100 L220 60 L220 150 L0 150 Z" fill="#cfe0cf" />
        <path d="M0 40 L220 30" stroke="#f4d29c" strokeWidth="6" fill="none" />
        <path d="M70 0 L120 150" stroke="#fff" strokeWidth="5" fill="none" />
        {/* 地點大頭針 */}
        <path d="M60 58 C60 50 72 50 72 58 C72 64 66 72 66 72 C66 72 60 64 60 58 Z" fill="#ea4335" />
        <circle cx="66" cy="58" r="2.5" fill="#fff" />
        {/* 右鍵選單 */}
        <rect x="66" y="60" width="140" height="82" rx="4" fill="#fff" stroke="#dadce0" />
        <rect x="66" y="60" width="140" height="22" rx="4" fill="#e8f0fe" />
        <text x="76" y="75" fontSize="11" fill="#1a73e8" fontWeight="bold">25.047675, 121.517055</text>
        <text x="76" y="97" fontSize="10" fill="#5f6368">這是哪裡？</text>
        <text x="76" y="113" fontSize="10" fill="#5f6368">附近的地點</text>
        <text x="76" y="129" fontSize="10" fill="#5f6368">列印</text>
        <text x="150" y="56" fontSize="9" fill="#ea4335">點這一列會複製座標</text>
      </svg>
      <div style={{ fontSize: 13, color: '#555', lineHeight: 1.9 }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>怎麼從 Google 地圖取得座標</div>
        <div>1. 打開 Google 地圖，找到要設定的地點。</div>
        <div>2. 在地點上按滑鼠右鍵(手機長按)。</div>
        <div>3. 點選單最上面那一列數字(經緯度)，會自動複製。</div>
        <div>4. 貼到上面的「貼上經緯度」欄位，按「貼上定位」。</div>
      </div>
    </div>
  )
}

interface CompanyFormValues {
  companyNum: string
  chName: string
  name4Short: string
  addr: string
  punchMethod: string
  gpsRadiusMeters: number
  enforceGpsRadius: boolean
  descr: string
}

/**
 * 地圖視角跟著pendingPosition/savedPosition移動：react-leaflet的MapContainer的center prop
 * 只在初次掛載時生效，之後改變不會自動移動視角，地址轉座標查到新位置、或套用/清除pending座標時，
 * 都要靠這個元件手動呼叫map.setView()把視角帶過去，否則新標出的紅點可能在畫面外看不到。
 */
function MapFlyTo({ position }: { position: [number, number] | null }) {
  const map = useMap()
  useEffect(() => {
    if (position) {
      map.setView(position, Math.max(map.getZoom(), 16))
    }
  }, [position, map])
  return null
}

/**
 * 地圖點選座標分兩步驟(先在地圖上點選、暫存成「待套用」的紅點，按「套用地圖座標」才真的寫進表單欄位)，
 * 不是點一下就直接存，比照ZK CompanyDetailCtrl既有的設計(避免地圖拖曳/點擊事件連續觸發時
 * 座標值不穩定跳動的既有已知問題)。
 */
function LocationPicker({
  savedPosition,
  pendingPosition,
  onPick,
}: {
  savedPosition: [number, number] | null
  pendingPosition: [number, number] | null
  onPick: (lat: number, lng: number) => void
}) {
  useMapEvents({
    click(e) {
      onPick(e.latlng.lat, e.latlng.lng)
    },
  })
  return (
    <>
      {savedPosition && <Marker position={savedPosition} icon={savedIcon} />}
      {pendingPosition && <Marker position={pendingPosition} icon={pendingIcon} />}
    </>
  )
}

export default function CompanyForm() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = !!id
  const [form] = Form.useForm<CompanyFormValues>()
  const [loading, setLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [geocoding, setGeocoding] = useState(false)
  const [savedPosition, setSavedPosition] = useState<[number, number] | null>(null)
  const [pendingPosition, setPendingPosition] = useState<[number, number] | null>(null)
  const [approxLocation, setApproxLocation] = useState<string>()
  const [coordInput, setCoordInput] = useState('')
  const [detail, setDetail] = useState<CompanyDetail>()
  const [customerSerial, setCustomerSerial] = useState('')
  const [customerLookupLoading, setCustomerLookupLoading] = useState(false)

  useEffect(() => {
    if (!isEdit) return
    setLoading(true)
    apiClient
      .get<CompanyDetail>(`/admin/companies/${id}`)
      .then((res) => {
        const d = res.data
        setDetail(d)
        form.setFieldsValue({
          companyNum: d.companyNum,
          chName: d.chName,
          name4Short: d.name4Short,
          addr: d.addr ?? '',
          punchMethod: d.punchMethod ?? 'GPS',
          gpsRadiusMeters: d.gpsRadiusMeters ?? 200,
          enforceGpsRadius: d.enforceGpsRadius,
          descr: d.descr ?? '',
        })
        if (d.latitude != null && d.longitude != null) {
          setSavedPosition([d.latitude, d.longitude])
        }
      })
      .catch((err) => {
        const axiosErr = err as { response?: { data?: string } }
        message.error(axiosErr.response?.data ?? '載入客戶資料失敗')
      })
      .finally(() => setLoading(false))
  }, [id, isEdit, form])

  // 座標存檔後查詢一次大約位置(縣市/行政區/路)，只是給管理者確認座標抓對了沒，不是必要欄位。
  useEffect(() => {
    if (!savedPosition) {
      setApproxLocation(undefined)
      return
    }
    setApproxLocation('查詢中...')
    reverseGeocode(savedPosition[0], savedPosition[1]).then((result) => setApproxLocation(result ?? undefined))
  }, [savedPosition])

  // 貼上從 Google 地圖複製的經緯度(格式例如 25.047675, 121.517055)，解析後標成待套用的紅點，
  // 跟地圖點選走同一套「先暫存、按套用才真的寫入」流程。
  const applyCoordInput = () => {
    const m = coordInput.trim().match(/^\s*(-?\d+(?:\.\d+)?)[\s,，]+(-?\d+(?:\.\d+)?)\s*$/)
    if (!m) {
      message.warning('格式不對，請貼上像「25.047675, 121.517055」這樣的經緯度(緯度在前、經度在後)')
      return
    }
    const lat = parseFloat(m[1])
    const lng = parseFloat(m[2])
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      message.warning('經緯度超出範圍(緯度 -90~90、經度 -180~180)，請確認是否貼反了')
      return
    }
    setPendingPosition([lat, lng])
    message.success('已在地圖上標出位置(紅點)，確認後按「套用地圖座標」才會儲存')
  }

  const applyPendingPosition = () => {
    if (pendingPosition) {
      setSavedPosition(pendingPosition)
      setPendingPosition(null)
      setCoordInput('')
    }
  }

  const lookupCustomer = async () => {
    if (!customerSerial.trim()) {
      message.error('請輸入客戶編號')
      return
    }
    setCustomerLookupLoading(true)
    try {
      const res = await apiClient.get<CustomerLookupResult>('/admin/companies/lookup-customer', {
        params: { serial: customerSerial.trim() },
      })
      form.setFieldsValue({
        companyNum: res.data.serial,
        chName: res.data.chName ?? undefined,
        name4Short: res.data.abbrName ?? undefined,
        addr: res.data.addr ?? undefined,
      })
      message.success('已帶入IMC客戶資料，請確認後再儲存')
    } catch (err) {
      const axiosErr = err as { response?: { data?: string } }
      message.error(axiosErr.response?.data ?? '查詢客戶編號失敗')
    } finally {
      setCustomerLookupLoading(false)
    }
  }

  const geocodeAddress = async () => {
    const addr = form.getFieldValue('addr') as string
    if (!addr || !addr.trim()) {
      message.warning('請先輸入地址')
      return
    }
    setGeocoding(true)
    try {
      const candidates = shortenAddressCandidates(addr.trim())
      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i]
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(candidate)}`,
          { headers: { 'Accept-Language': 'zh-TW' } },
        )
        const results = (await res.json()) as { lat: string; lon: string }[]
        if (results.length > 0) {
          setPendingPosition([parseFloat(results[0].lat), parseFloat(results[0].lon)])
          if (i === 0) {
            message.success('已在地圖上標出查詢到的位置，請確認後按「套用地圖座標」')
          } else {
            message.warning(
              `完整地址查無座標，已改用「${candidate}」查到附近位置，請在地圖上微調後按「套用地圖座標」`,
            )
          }
          return
        }
      }
      message.warning('查無這個地址附近的座標，請改用地圖手動點選')
    } catch {
      message.error('地址轉座標查詢失敗，請改用地圖手動點選')
    } finally {
      setGeocoding(false)
    }
  }

  const onFinish = async (values: CompanyFormValues) => {
    setSubmitting(true)
    try {
      const base = {
        chName: values.chName,
        name4Short: values.name4Short,
        addr: values.addr || undefined,
        latitude: savedPosition?.[0],
        longitude: savedPosition?.[1],
        punchMethod: values.punchMethod,
        gpsRadiusMeters: values.gpsRadiusMeters,
        enforceGpsRadius: values.enforceGpsRadius,
        descr: values.descr || undefined,
      }
      if (isEdit) {
        const body: CompanyUpdateRequest = base
        await apiClient.put(`/admin/companies/${id}`, body)
        message.success('已更新客戶')
      } else {
        const body: CompanyCreateRequest = { ...base, companyNum: values.companyNum }
        await apiClient.post('/admin/companies', body)
        message.success('已新增客戶')
      }
      navigate('/companies')
    } catch (err) {
      const axiosErr = err as { response?: { data?: string } }
      message.error(axiosErr.response?.data ?? (isEdit ? '更新失敗' : '新增失敗'))
    } finally {
      setSubmitting(false)
    }
  }

  const mapCenter = pendingPosition ?? savedPosition ?? DEFAULT_CENTER

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f6f8' }}>
      <PageHeader
        title={
          <Space>
            <a onClick={() => navigate('/companies')}>客戶維護</a>
            <span style={{ fontSize: 18, fontWeight: 600 }}>{isEdit ? '編輯客戶' : '新增客戶'}</span>
          </Space>
        }
        actions={isEdit && <a onClick={() => navigate(`/dispatch-cases?companyId=${id}`)}>前往個案維護 / 班表 →</a>}
      />
      <div style={{ maxWidth: 720, margin: '32px auto', width: '100%', background: '#fff', borderRadius: 12, padding: 32 }}>
        <Spin spinning={loading}>
          {!isEdit && (
            <div style={{ marginBottom: 24, padding: 16, background: '#f5f6f8', borderRadius: 8 }}>
              <div style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>
                可先輸入客戶編號查詢IMC系統，自動帶入下方客戶名稱/客戶簡稱/客戶地址
              </div>
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  placeholder="客戶編號"
                  value={customerSerial}
                  onChange={(e) => setCustomerSerial(e.target.value)}
                  onPressEnter={lookupCustomer}
                />
                <Button onClick={lookupCustomer} loading={customerLookupLoading}>
                  查詢
                </Button>
              </Space.Compact>
            </div>
          )}
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            initialValues={{ punchMethod: 'GPS', gpsRadiusMeters: 200, enforceGpsRadius: false }}
          >
            {isEdit ? (
              <Form.Item label="客戶編號" tooltip="IMC客戶編號">
                <Input value={detail?.companyNum} disabled />
              </Form.Item>
            ) : (
              <Form.Item
                name="companyNum"
                label="客戶編號"
                tooltip="IMC客戶編號"
                rules={[{ required: true, message: '請輸入客戶編號' }]}
              >
                <Input placeholder="客戶編號" />
              </Form.Item>
            )}
            <Form.Item name="chName" label="客戶名稱" rules={[{ required: true, message: '請輸入客戶名稱' }]}>
              <Input placeholder="客戶名稱" />
            </Form.Item>
            <Form.Item name="name4Short" label="客戶簡稱" rules={[{ required: true, message: '請輸入客戶簡稱' }]}>
              <Input placeholder="客戶簡稱" />
            </Form.Item>
            <Form.Item label="客戶地址">
              <Space.Compact style={{ width: '100%' }}>
                <Form.Item name="addr" noStyle>
                  <Input placeholder="客戶地址" />
                </Form.Item>
                <Button loading={geocoding} onClick={geocodeAddress}>
                  地址轉座標
                </Button>
              </Space.Compact>
            </Form.Item>
            <Form.Item name="punchMethod" label="打卡方式">
              <Select options={PUNCH_METHOD_OPTIONS} />
            </Form.Item>
            <Form.Item name="gpsRadiusMeters" label="GPS打卡有效半徑(公尺)">
              <InputNumber min={1} style={{ width: 200 }} />
            </Form.Item>
            <Form.Item
              name="enforceGpsRadius"
              label="打卡方圓範圍外可進行打卡"
              tooltip="允許(預設)：員工在有效半徑外仍可打卡，只記錄距離供事後查核；不允許：範圍外會直接擋下打卡(沒有定位也會被擋)，只在打卡方式為GPS時有意義"
            >
              <Radio.Group
                options={[
                  { label: '允許', value: false },
                  { label: '不允許', value: true },
                ]}
              />
            </Form.Item>
            <Form.Item label="打卡地點座標">
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 13, color: '#666', marginBottom: 6 }}>
                  貼上經緯度：把從 Google 地圖複製的座標貼進來(緯度在前、經度在後)，比地址轉座標準。
                </div>
                <Space.Compact style={{ width: '100%', maxWidth: 420 }}>
                  <Input
                    value={coordInput}
                    onChange={(e) => setCoordInput(e.target.value)}
                    onPressEnter={applyCoordInput}
                    placeholder="例如 25.047675, 121.517055"
                    allowClear
                  />
                  <Button type="primary" onClick={applyCoordInput}>
                    貼上定位
                  </Button>
                </Space.Compact>
                <GoogleMapHint />
              </div>
              <div style={{ marginBottom: 8, fontSize: 13, color: '#666' }}>
                或在地圖上點選要設定的位置(紅點)，確認無誤後按「套用地圖座標」(藍點)才會真的儲存。
                {savedPosition && (
                  <span>
                    　目前座標：{savedPosition[0].toFixed(6)}, {savedPosition[1].toFixed(6)}
                    {approxLocation && `(大約位置：${approxLocation})`}
                  </span>
                )}
              </div>
              <MapContainer
                center={mapCenter}
                zoom={savedPosition || pendingPosition ? 16 : 7}
                maxZoom={19}
                style={{ height: 300, width: '100%' }}
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  maxZoom={19}
                />
                <LocationPicker
                  savedPosition={savedPosition}
                  pendingPosition={pendingPosition}
                  onPick={(lat, lng) => setPendingPosition([lat, lng])}
                />
                <MapFlyTo position={pendingPosition ?? savedPosition} />
              </MapContainer>
              {pendingPosition && (
                <div style={{ marginTop: 8 }}>
                  <Space>
                    <Button type="primary" onClick={applyPendingPosition}>
                      套用地圖座標
                    </Button>
                    <Button onClick={() => setPendingPosition(null)}>取消</Button>
                  </Space>
                </div>
              )}
            </Form.Item>
            <Form.Item name="descr" label="備註">
              <Input.TextArea placeholder="備註" rows={3} />
            </Form.Item>
            {isEdit && detail && (
              <div style={{ marginBottom: 16, fontSize: 12, color: '#999' }}>
                建立時間：{formatDateTime(detail.createdAt)}　建立者：{detail.createdBy ?? '-'}　異動時間：
                {formatDateTime(detail.updatedAt)}　異動者：{detail.updatedBy ?? '-'}
              </div>
            )}
            <Form.Item style={{ marginBottom: 0 }}>
              <Space>
                <Button type="primary" htmlType="submit" loading={submitting}>
                  儲存
                </Button>
                <Button onClick={() => navigate('/companies')}>取消</Button>
              </Space>
            </Form.Item>
          </Form>
        </Spin>
      </div>
    </Layout>
  )
}
