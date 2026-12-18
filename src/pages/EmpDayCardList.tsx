import { useEffect, useState } from 'react'
import { Button, InputNumber, Layout, Modal, Select, Space, Table, Tag, message } from 'antd'
import type { ColumnsType } from 'antd/es/table'
import { apiClient, resolveDefaultCompanyId, resolveDefaultDispatchCaseId, sortCompaniesTemplateLast } from '../api/client'
import type { CompanyListItem, DispatchCaseItem, EmpDayCardRow, EmpDayPunch, EmployeeListItem, LogPage } from '../types'
import { formatDate } from '../utils/formatDate'
import { compareDates, compareNumericLabels, compareStrings } from '../utils/tableSort'
import PageHeader from '../components/PageHeader'
import ResultCount from '../components/ResultCount'
import PageSizeSelect from '../components/PageSizeSelect'
import ApproxLocationLink from '../components/ApproxLocationLink'

const ALL_EMPLOYEES = 0
const WHOLE_MONTH = 0
const today = new Date()

export default function EmpDayCardList() {
  const [companies, setCompanies] = useState<CompanyListItem[]>([])
  const [companyId, setCompanyId] = useState<number>()
  const [dispatchCases, setDispatchCases] = useState<DispatchCaseItem[]>([])
  const [dispatchCaseId, setDispatchCaseId] = useState<number>()
  const [employees, setEmployees] = useState<EmployeeListItem[]>([])
  const [employeeId, setEmployeeId] = useState<number>(ALL_EMPLOYEES)
  const [year, setYear] = useState(today.getFullYear())
  const [month, setMonth] = useState(today.getMonth() + 1)
  const [day, setDay] = useState<number>(today.getDate())
  const [rows, setRows] = useState<EmpDayCardRow[]>([])
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const [loading, setLoading] = useState(false)
  const [photoModal, setPhotoModal] = useState<{ title: string; url: string }>()
  const [punchModal, setPunchModal] = useState<{ title: string; punches?: EmpDayPunch[] }>()

  useEffect(() => {
    apiClient
      .get<LogPage<CompanyListItem>>('/admin/companies', { params: { page: 0, size: 200 } })
      .then((res) => {
        setCompanies(res.data.content)
        const defaultCompanyId = resolveDefaultCompanyId(res.data.content)
        if (defaultCompanyId) {
          setCompanyId(defaultCompanyId)
        }
      })
      .catch(() => message.error('載入客戶清單失敗'))
  }, [])

  // 選擇客戶改變時，重置個案/員工，並重新載入這家客戶的派遣個案清單。
  useEffect(() => {
    setDispatchCaseId(undefined)
    setDispatchCases([])
    setEmployeeId(ALL_EMPLOYEES)
    if (!companyId) return
    apiClient
      .get<DispatchCaseItem[]>(`/admin/companies/${companyId}/dispatch-cases`)
      .then((res) => {
        setDispatchCases(res.data)
        setDispatchCaseId(resolveDefaultDispatchCaseId(res.data, companyId))
      })
      .catch(() => setDispatchCases([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId])

  // 選擇個案改變時，重置員工，並依目前的客戶+個案重新載入員工清單(個案未選時只依客戶篩選)。
  useEffect(() => {
    setEmployeeId(ALL_EMPLOYEES)
    setEmployees([])
    // 員工下拉只列「所選個案」裡的員工，不是整家客戶的員工：還沒選個案(含換客戶後個案清單尚在載入)時不查詢，
    // 避免用「未選個案=整家客戶」的查詢結果晚回來、蓋掉之後才回來的個案員工清單。
    if (!companyId || !dispatchCaseId) return
    let cancelled = false
    apiClient
      .get<LogPage<EmployeeListItem>>('/admin/employees', {
        params: { companyId, dispatchCaseId, page: 0, size: 500 },
      })
      .then((res) => {
        if (!cancelled) setEmployees(res.data.content)
      })
      .catch(() => {
        if (!cancelled) setEmployees([])
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, dispatchCaseId])

  const fetchRows = () => {
    if (!companyId) return
    if (employeeId === ALL_EMPLOYEES && day === WHOLE_MONTH) {
      message.warning('「全部員工」不能搭配「全月」查詢，請指定單一員工或選擇單一日期')
      return
    }
    setLoading(true)
    apiClient
      .get<EmpDayCardRow[]>('/admin/emp-day-cards', {
        params: { companyId, employeeId, year, month, day },
      })
      .then((res) => {
        setRows(res.data)
        setPage(0)
      })
      .catch((err) => {
        const axiosErr = err as { response?: { data?: string } }
        message.error(axiosErr.response?.data ?? '查詢失敗')
      })
      .finally(() => setLoading(false))
  }

  const viewPhoto = async (cardId: number, type: 'start' | 'end', title: string) => {
    try {
      const res = await apiClient.get(`/admin/emp-day-cards/${cardId}/photo/${type}`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data as Blob)
      setPhotoModal({ title, url })
    } catch {
      message.error('載入照片失敗')
    }
  }

  // 點開某位員工某一天的全部打卡明細(每按一次打卡一筆)，主表只看得到第一筆(上班)/最後一筆(下班)。
  const viewPunches = (record: EmpDayCardRow) => {
    setPunchModal({ title: `${record.employeeChname} ${formatDate(record.rowDate)} 打卡明細` })
    apiClient
      .get<EmpDayPunch[]>(`/admin/emp-day-cards/${record.employeeId}/punches`, { params: { day: record.rowDate } })
      .then((res) => setPunchModal({ title: `${record.employeeChname} ${formatDate(record.rowDate)} 打卡明細`, punches: res.data }))
      .catch(() => {
        message.error('載入打卡明細失敗')
        setPunchModal(undefined)
      })
  }

  const punchColumns: ColumnsType<EmpDayPunch> = [
    { title: '序號', key: 'seq', width: 60, render: (_, __, index) => index + 1 },
    { title: '打卡時間', dataIndex: 'punchTime', key: 'punchTime' },
    {
      title: '定位',
      key: 'location',
      render: (_, p) =>
        p.correction ? (
          <Tag>補卡</Tag>
        ) : p.locationValid == null ? (
          '-'
        ) : (
          <Tag color={p.locationValid ? 'blue' : 'red'}>{p.locationValid ? '範圍內' : '超出範圍'}</Tag>
        ),
    },
    {
      title: '距離',
      key: 'distance',
      render: (_, p) => (p.distanceMeters == null ? '-' : `${Math.round(p.distanceMeters)} 公尺`),
    },
    {
      title: '定位誤差',
      key: 'accuracy',
      render: (_, p) =>
        p.accuracyMeters == null ? (
          '-'
        ) : (
          <span style={{ color: p.accuracyMeters > 100 ? '#d46b08' : undefined }}>
            約 {Math.round(p.accuracyMeters)} 公尺
          </span>
        ),
    },
    {
      title: '大約位置',
      key: 'approx',
      render: (_, p) => <ApproxLocationLink latitude={p.latitude} longitude={p.longitude} />,
    },
  ]

  const closePhotoModal = () => {
    if (photoModal) {
      URL.revokeObjectURL(photoModal.url)
    }
    setPhotoModal(undefined)
  }

  const columns: ColumnsType<EmpDayCardRow> = [
    {
      title: '序號',
      key: 'seq',
      width: 60,
      render: (_, __, index) => page * pageSize + index + 1,
    },
    {
      title: '員工編號',
      dataIndex: 'employeeNum',
      key: 'employeeNum',
      sorter: (a, b) => compareStrings(a.employeeNum, b.employeeNum),
    },
    {
      title: '姓名',
      dataIndex: 'employeeChname',
      key: 'employeeChname',
      sorter: (a, b) => compareStrings(a.employeeChname, b.employeeChname),
    },
    {
      title: '日期',
      dataIndex: 'rowDate',
      key: 'rowDate',
      render: formatDate,
      sorter: (a, b) => compareDates(a.rowDate, b.rowDate),
    },
    {
      title: '班別',
      dataIndex: 'workTypeLabel',
      key: 'workTypeLabel',
      sorter: (a, b) => compareStrings(a.workTypeLabel, b.workTypeLabel),
    },
    {
      title: '班表時段',
      dataIndex: 'scheduleTimeLabel',
      key: 'scheduleTimeLabel',
      sorter: (a, b) => compareStrings(a.scheduleTimeLabel, b.scheduleTimeLabel),
    },
    {
      title: '狀態',
      dataIndex: 'punchedLabel',
      key: 'punchedLabel',
      render: (v: string, record) => <Tag color={record.punched ? 'blue' : 'red'}>{v}</Tag>,
      sorter: (a, b) => compareStrings(a.punchedLabel, b.punchedLabel),
    },
    {
      title: '上班打卡',
      dataIndex: 'startTimeLabel',
      key: 'startTimeLabel',
      sorter: (a, b) => compareStrings(a.startTimeLabel, b.startTimeLabel),
    },
    {
      title: '下班打卡',
      dataIndex: 'endTimeLabel',
      key: 'endTimeLabel',
      sorter: (a, b) => compareStrings(a.endTimeLabel, b.endTimeLabel),
    },
    {
      title: '有效工時',
      dataIndex: 'effectiveHoursLabel',
      key: 'effectiveHoursLabel',
      sorter: (a, b) => compareNumericLabels(a.effectiveHoursLabel, b.effectiveHoursLabel),
    },
    {
      title: '定位',
      key: 'location',
      render: (_, record) =>
        record.locationValid == null ? '' : <Tag color={record.locationValid ? 'blue' : 'red'}>{record.locationValid ? '範圍內' : '超出範圍'}</Tag>,
      sorter: (a, b) => compareStrings(String(a.locationValid ?? ''), String(b.locationValid ?? '')),
    },
    {
      title: '上班大約位置',
      key: 'startApproxLocation',
      render: (_, record) => <ApproxLocationLink latitude={record.startLatitude} longitude={record.startLongitude} />,
    },
    {
      title: '下班大約位置',
      key: 'endApproxLocation',
      render: (_, record) => <ApproxLocationLink latitude={record.endLatitude} longitude={record.endLongitude} />,
    },
    {
      title: '打卡明細',
      key: 'punches',
      render: (_, record) => (record.punched ? <a onClick={() => viewPunches(record)}>查看明細</a> : ''),
    },
    {
      title: '照片',
      key: 'photo',
      render: (_, record) => (
        <Space>
          {record.hasStartPhoto && record.cardId && (
            <a onClick={() => viewPhoto(record.cardId as number, 'start', `${record.employeeChname} 上班照片`)}>上班照片</a>
          )}
          {record.hasEndPhoto && record.cardId && (
            <a onClick={() => viewPhoto(record.cardId as number, 'end', `${record.employeeChname} 下班照片`)}>下班照片</a>
          )}
        </Space>
      ),
    },
  ]

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f6f8' }}>
      <PageHeader title="員工每日打卡" />
      <div style={{ padding: 24 }}>
        <Space style={{ marginBottom: 16 }} wrap>
          <span>選擇客戶：</span>
          <Select
            style={{ width: 360 }}
            placeholder="選擇客戶"
            value={companyId}
            onChange={setCompanyId}
            options={sortCompaniesTemplateLast(companies).map((c) => ({
              value: c.id,
              label: c.template ? `[樣板] ${c.companyNum} ${c.chName}` : `${c.companyNum} ${c.chName}`,
            }))}
          />
          <span>選擇個案：</span>
          <Select
            style={{ width: 200 }}
            placeholder="個案(全部)"
            allowClear
            value={dispatchCaseId}
            onChange={setDispatchCaseId}
            options={dispatchCases.map((d) => ({ value: d.id, label: d.caseCode }))}
          />
          <span>選擇員工：</span>
          <Select
            style={{ width: 200 }}
            value={employeeId}
            onChange={setEmployeeId}
            options={[
              { value: ALL_EMPLOYEES, label: '全部員工' },
              ...employees.map((e) => ({ value: e.id, label: `${e.employeenum} ${e.chname}` })),
            ]}
            showSearch
            optionFilterProp="label"
          />
          <InputNumber value={year} onChange={(v) => setYear(v ?? today.getFullYear())} style={{ width: 100 }} addonAfter="年" />
          <InputNumber value={month} min={1} max={12} onChange={(v) => setMonth(v ?? 1)} style={{ width: 90 }} addonAfter="月" />
          <Select
            style={{ width: 120 }}
            value={day}
            onChange={setDay}
            options={[
              { value: WHOLE_MONTH, label: '全月' },
              ...Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: `${i + 1}日` })),
            ]}
          />
          <Button type="primary" onClick={fetchRows}>
            查詢
          </Button>
        </Space>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
          <Space>
            <ResultCount count={rows.length} />
            <PageSizeSelect
              value={pageSize}
              onChange={(v) => {
                setPageSize(v)
                setPage(0)
              }}
            />
          </Space>
        </div>
        <Table
          rowKey={(r) => `${r.employeeId}-${r.rowDate}`}
          loading={loading}
          columns={columns}
          dataSource={rows}
          pagination={{
            current: page + 1,
            pageSize,
            total: rows.length,
            showSizeChanger: false,
            onChange: (nextPage) => setPage(nextPage - 1),
          }}
        />
      </div>
      <Modal
        title={punchModal?.title}
        open={!!punchModal}
        onCancel={() => setPunchModal(undefined)}
        footer={null}
        width={800}
        destroyOnHidden
      >
        <Table
          rowKey={(_, index) => String(index)}
          size="small"
          loading={!punchModal?.punches}
          columns={punchColumns}
          dataSource={punchModal?.punches ?? []}
          pagination={false}
          locale={{ emptyText: '這一天沒有打卡明細' }}
        />
      </Modal>
      <Modal title={photoModal?.title} open={!!photoModal} onCancel={closePhotoModal} footer={null}>
        {photoModal && <img src={photoModal.url} alt={photoModal.title} style={{ width: '100%' }} />}
      </Modal>
    </Layout>
  )
}
