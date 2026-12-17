import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Layout, Modal, Space, Table, Tabs, Tag, message } from 'antd'
import {
  ApartmentOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeInvisibleOutlined,
  StarFilled,
  StarOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import type { ColumnsType } from 'antd/es/table'
import { apiClient, isAdvisorRole } from '../api/client'
import type { CompanyListItem, LogPage } from '../types'
import { PUNCH_METHOD_OPTIONS } from '../types'
import { imcCustomerDetailUrl } from '../utils/imcLinks'
import { compareNumbers, compareStrings } from '../utils/tableSort'
import PageHeader from '../components/PageHeader'
import ActionIcon from '../components/ActionIcon'
import ResultCount from '../components/ResultCount'
import PageSizeSelect from '../components/PageSizeSelect'

type CompanyStatus = 'ACTIVE' | 'HIDDEN' | 'DELETED'

const STATUS_TABS: { key: CompanyStatus; label: string }[] = [
  { key: 'ACTIVE', label: '使用中' },
  { key: 'HIDDEN', label: '已隱藏' },
  { key: 'DELETED', label: '已刪除' },
]

export default function CompanyList() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<LogPage<CompanyListItem>>()
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const [status, setStatus] = useState<CompanyStatus>('ACTIVE')

  const fetchCompanies = useCallback(async (targetPage: number, targetStatus: CompanyStatus, size: number) => {
    setLoading(true)
    try {
      const res = await apiClient.get<LogPage<CompanyListItem>>('/admin/companies', {
        params: { page: targetPage, size, status: targetStatus },
      })
      setData(res.data)
    } catch (err) {
      const axiosErr = err as { response?: { data?: string } }
      message.error(axiosErr.response?.data ?? '載入客戶清單失敗')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchCompanies(page, status, pageSize)
  }, [page, status, pageSize, fetchCompanies])

  const handleSetTemplate = (record: CompanyListItem) => {
    Modal.confirm({
      title: '確定要把這家客戶設為樣板客戶？',
      content: (
        <>
          客戶：{record.chName}
          <br />
          全系統同一時間只會有一家樣板客戶，設定後原本的樣板客戶會自動取消。
          <br />
          其他客戶可以在「假別維護」「加班別維護」畫面選擇從樣板客戶複製設定當起始值。
        </>
      ),
      onOk: async () => {
        try {
          await apiClient.post(`/admin/companies/${record.id}/set-template`)
          message.success('已設為樣板客戶')
          fetchCompanies(page, status, pageSize)
        } catch (err) {
          const axiosErr = err as { response?: { data?: string } }
          message.error(axiosErr.response?.data ?? '設定失敗')
        }
      },
    })
  }

  const handleUnsetTemplate = (record: CompanyListItem) => {
    Modal.confirm({
      title: '確定要取消這家客戶的樣板客戶標記？',
      content: `客戶：${record.chName}`,
      onOk: async () => {
        try {
          await apiClient.post(`/admin/companies/${record.id}/unset-template`)
          message.success('已取消樣板客戶標記')
          fetchCompanies(page, status, pageSize)
        } catch (err) {
          const axiosErr = err as { response?: { data?: string } }
          message.error(axiosErr.response?.data ?? '設定失敗')
        }
      },
    })
  }

  /** 移走或還原後，如果這一頁已經沒有資料就退回前一頁。 */
  const reloadAfterMove = () => {
    if (page > 0 && data?.content.length === 1) {
      setPage(page - 1)
    } else {
      fetchCompanies(page, status, pageSize)
    }
  }

  const confirmMove = (
    record: CompanyListItem,
    action: string,
    hint: string,
    request: () => Promise<unknown>,
    danger = false,
  ) => {
    Modal.confirm({
      title: `確定要${action}這家客戶？`,
      content: (
        <>
          客戶：{record.companyNum} {record.chName}
          <br />
          {hint}
        </>
      ),
      okType: danger ? 'danger' : 'primary',
      onOk: async () => {
        try {
          await request()
          message.success(`已${action}`)
          reloadAfterMove()
        } catch (err) {
          const axiosErr = err as { response?: { data?: string } }
          message.error(axiosErr.response?.data ?? `${action}失敗`)
        }
      },
    })
  }

  const handleHide = (record: CompanyListItem) =>
    confirmMove(record, '隱藏', '會移到「已隱藏」頁，您可以隨時取消隱藏。底下的個案和員工不受影響。', () =>
      apiClient.post(`/admin/companies/${record.id}/hide`),
    )

  const handleDelete = (record: CompanyListItem) =>
    confirmMove(
      record,
      '刪除',
      '會移到「已刪除」頁，您可以隨時取消刪除。底下的個案和員工不受影響，員工仍可打卡。',
      () => apiClient.delete(`/admin/companies/${record.id}`),
      true,
    )

  const restoreLabel = status === 'DELETED' ? '取消刪除' : '取消隱藏'

  const handleRestore = (record: CompanyListItem) =>
    confirmMove(record, restoreLabel, '會回到「使用中」頁。', () =>
      apiClient.post(`/admin/companies/${record.id}/restore`),
    )

  const columns: ColumnsType<CompanyListItem> = [
    {
      title: '序號',
      key: 'seq',
      width: 60,
      render: (_, __, index) => page * pageSize + index + 1,
    },
    {
      title: '客戶編號',
      dataIndex: 'companyNum',
      key: 'companyNum',
      render: (v: string) => (
        <a href={imcCustomerDetailUrl(v)} target="_blank" rel="noreferrer">
          {v}
        </a>
      ),
      sorter: (a, b) => compareStrings(a.companyNum, b.companyNum),
    },
    {
      title: '客戶名稱',
      dataIndex: 'chName',
      key: 'chName',
      render: (v: string, record) => (
        <>
          {v}
          {record.template && (
            <Tag color="gold" style={{ marginLeft: 8 }}>
              樣板客戶
            </Tag>
          )}
        </>
      ),
      sorter: (a, b) => compareStrings(a.chName, b.chName),
    },
    {
      title: '簡稱',
      dataIndex: 'name4Short',
      key: 'name4Short',
      sorter: (a, b) => compareStrings(a.name4Short, b.name4Short),
    },
    {
      title: '客戶地址',
      dataIndex: 'addr',
      key: 'addr',
      render: (v: string | null) => v ?? '-',
      sorter: (a, b) => compareStrings(a.addr, b.addr),
    },
    {
      title: '打卡方式',
      dataIndex: 'punchMethod',
      key: 'punchMethod',
      render: (v: string | null) => PUNCH_METHOD_OPTIONS.find((o) => o.value === v)?.label ?? v ?? '-',
      sorter: (a, b) =>
        compareStrings(
          PUNCH_METHOD_OPTIONS.find((o) => o.value === a.punchMethod)?.label ?? a.punchMethod,
          PUNCH_METHOD_OPTIONS.find((o) => o.value === b.punchMethod)?.label ?? b.punchMethod,
        ),
    },
    {
      title: 'GPS打卡有效半徑(公尺)',
      dataIndex: 'gpsRadiusMeters',
      key: 'gpsRadiusMeters',
      render: (v: number | null) => v ?? '-',
      sorter: (a, b) => compareNumbers(a.gpsRadiusMeters, b.gpsRadiusMeters),
    },
    {
      title: '備註',
      dataIndex: 'descr',
      key: 'descr',
      ellipsis: true,
      render: (v: string | null) => v ?? '-',
      sorter: (a, b) => compareStrings(a.descr, b.descr),
    },
    ...(status === 'ACTIVE'
      ? []
      : [
          {
            title: status === 'DELETED' ? '刪除者' : '隱藏者',
            dataIndex: 'hiddenBy',
            key: 'hiddenBy',
            render: (v: string | null) => v || '-',
          },
        ]),
    {
      title: '操作',
      key: 'action',
      render: (_, record) =>
        record.hidden ? (
          <Space size="small">
            <ActionIcon
              title={restoreLabel}
              icon={<UndoOutlined />}
              disabled={!record.restorable}
              onClick={() => handleRestore(record)}
            />
          </Space>
        ) : (
          <Space size="small">
            <ActionIcon
              title="個案維護/班表"
              icon={<ApartmentOutlined />}
              onClick={() => navigate(`/dispatch-cases?companyId=${record.id}`)}
            />
            <ActionIcon
              title="編輯"
              icon={<EditOutlined />}
              disabled={!record.editable}
              onClick={() => navigate(`/companies/${record.id}`)}
            />
            {!isAdvisorRole() &&
              (record.template ? (
                <ActionIcon title="取消樣板" icon={<StarFilled />} onClick={() => handleUnsetTemplate(record)} />
              ) : (
                <ActionIcon title="設為樣板" icon={<StarOutlined />} onClick={() => handleSetTemplate(record)} />
              ))}
            <ActionIcon
              title="隱藏"
              icon={<EyeInvisibleOutlined />}
              disabled={!record.editable}
              onClick={() => handleHide(record)}
            />
            <ActionIcon
              title="刪除"
              icon={<DeleteOutlined />}
              danger
              disabled={!record.editable}
              onClick={() => handleDelete(record)}
            />
          </Space>
        ),
    },
  ]

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f6f8' }}>
      <PageHeader
        title="客戶維護"
        actions={
          <Button type="primary" onClick={() => navigate('/companies/new')}>
            新增客戶
          </Button>
        }
      />
      <div style={{ padding: 24 }}>
        <Tabs
          activeKey={status}
          items={STATUS_TABS}
          onChange={(key) => {
            setData(undefined)
            setStatus(key as CompanyStatus)
            setPage(0)
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 16 }}>
          <Space>
            <ResultCount count={data?.totalElements} />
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
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={data?.content ?? []}
          pagination={{
            current: page + 1,
            pageSize,
            total: data?.totalElements ?? 0,
            showSizeChanger: false,
            onChange: (nextPage) => setPage(nextPage - 1),
          }}
        />
      </div>
    </Layout>
  )
}
