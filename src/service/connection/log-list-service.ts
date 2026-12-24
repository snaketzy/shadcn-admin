import { query, execute } from './db'

export interface LogListRow {
  log_id: number
  log_table_name: string | null
  log_table_primary_key: string | null
  log_table_primary_key_value: string | null
  log_field_name: string | null
  log_filed_old_value: string | null
  log_field_new_value: string | null
  log_date: string | null
}

export type LogOp = 'INSERT' | 'UPDATE' | 'DELETE'

function valueToStr(v: unknown, maxLen = 500): string | null {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    const s = String(v)
    return s.length > maxLen ? s.slice(0, maxLen) : s
  }
  try {
    const s = JSON.stringify(v)
    return s.length > maxLen ? s.slice(0, maxLen) : s
  } catch {
    const s = String(v)
    return s.length > maxLen ? s.slice(0, maxLen) : s
  }
}

export async function writeAuditLogs(records: {
  log_table_name: string
  log_table_primary_key?: string | null
  log_table_primary_key_value?: string | number | null
  log_field_name: string
  log_filed_old_value?: unknown
  log_field_new_value?: unknown
  log_date?: string | Date | null
}[]): Promise<void> {
  if (!records || records.length === 0) return
  const placeholders = records.map(() => '(?, ?, ?, ?, ?, ?, COALESCE(?, NOW()))').join(', ')
  const params: (string | Date | null)[] = []
  for (const r of records) {
    params.push(
      r.log_table_name ?? null,
      valueToStr(r.log_table_primary_key, 45),
      valueToStr(r.log_table_primary_key_value, 45),
      r.log_field_name ?? null,
      valueToStr(r.log_filed_old_value, 500),
      valueToStr(r.log_field_new_value, 500),
      r.log_date ?? null
    )
  }
  await execute(
    `INSERT INTO \`log_list\`
       (log_table_name, log_table_primary_key, log_table_primary_key_value,
        log_field_name, log_filed_old_value, log_field_new_value, log_date)
     VALUES ${placeholders}`,
    params as any
  )
}

function pickPrimaryKeyValue<Row extends Record<string, any>>(
  row: Row | null | undefined,
  primaryKeyField: string | null,
  explicitValue: string | number | null | undefined
): string | number | null {
  if (explicitValue !== undefined && explicitValue !== null) return explicitValue
  if (!row || !primaryKeyField) return null
  const v = (row as any)[primaryKeyField]
  if (v === undefined || v === null) return null
  return v
}

export async function auditInsert<Row extends Record<string, any>>(
  tableName: string,
  newRow: Row,
  opts: {
    excludeFields?: string[]
    primaryKeyField?: string
    primaryKeyValue?: string | number | null
  } = {}
): Promise<void> {
  if (!newRow) return
  const exclude = new Set(opts.excludeFields ?? [])
  const pkField = opts.primaryKeyField ?? null
  const pkValue = pickPrimaryKeyValue(newRow, pkField, opts.primaryKeyValue)
  const records = Object.keys(newRow)
    .filter((k) => !exclude.has(k))
    .map((k) => ({
      log_table_name: tableName,
      log_table_primary_key: pkField,
      log_table_primary_key_value: pkValue,
      log_field_name: k,
      log_filed_old_value: null,
      log_field_new_value: (newRow as any)[k],
    }))
  await writeAuditLogs(records)
}

export async function auditDelete<Row extends Record<string, any>>(
  tableName: string,
  oldRow: Row,
  opts: {
    excludeFields?: string[]
    primaryKeyField?: string
    primaryKeyValue?: string | number | null
  } = {}
): Promise<void> {
  if (!oldRow) return
  const exclude = new Set(opts.excludeFields ?? [])
  const pkField = opts.primaryKeyField ?? null
  const pkValue = pickPrimaryKeyValue(oldRow, pkField, opts.primaryKeyValue)
  const records = Object.keys(oldRow)
    .filter((k) => !exclude.has(k))
    .map((k) => ({
      log_table_name: tableName,
      log_table_primary_key: pkField,
      log_table_primary_key_value: pkValue,
      log_field_name: k,
      log_filed_old_value: (oldRow as any)[k],
      log_field_new_value: null,
    }))
  await writeAuditLogs(records)
}

export async function auditBulkDelete<Row extends Record<string, any>>(
  tableName: string,
  oldRows: Row[],
  opts: {
    excludeFields?: string[]
    primaryKeyField?: string
  } = {}
): Promise<void> {
  if (!oldRows || oldRows.length === 0) return
  for (const r of oldRows) await auditDelete(tableName, r, opts)
}

export async function auditUpdate<
  OldRow extends Record<string, any>,
  Data extends Record<string, any>
>(
  tableName: string,
  oldRow: OldRow,
  newRow: OldRow,
  _data: Data,
  opts: {
    excludeFields?: string[]
    primaryKeyField?: string
    primaryKeyValue?: string | number | null
  } = {}
): Promise<void> {
  if (!oldRow || !newRow) return
  const exclude = new Set(opts.excludeFields ?? [])
  const pkField = opts.primaryKeyField ?? null
  const pkValue =
    opts.primaryKeyValue !== undefined && opts.primaryKeyValue !== null
      ? opts.primaryKeyValue
      : oldRow && pkField
        ? (oldRow as any)[pkField] ?? (newRow as any)[pkField] ?? null
        : newRow && pkField
          ? (newRow as any)[pkField] ?? null
          : null
  const allKeys = new Set<string>([
    ...Object.keys(oldRow),
    ...Object.keys(newRow),
  ])
  const records: {
    log_table_name: string
    log_table_primary_key: string | null
    log_table_primary_key_value: string | number | null
    log_field_name: string
    log_filed_old_value: unknown
    log_field_new_value: unknown
  }[] = []
  for (const k of allKeys) {
    if (exclude.has(k)) continue
    const ov = (oldRow as any)[k]
    const nv = (newRow as any)[k]
    const ovStr = valueToStr(ov, 500)
    const nvStr = valueToStr(nv, 500)
    if (ovStr === nvStr) continue
    records.push({
      log_table_name: tableName,
      log_table_primary_key: pkField,
      log_table_primary_key_value: pkValue,
      log_field_name: k,
      log_filed_old_value: ov,
      log_field_new_value: nv,
    })
  }
  await writeAuditLogs(records)
}

export interface VesselInchargeHistoryEntry {
  log_id: number
  log_filed_old_value: string | null
  log_field_new_value: string | null
  log_date: string | null
}

export async function updateVesselInchargeHistory(
  vesselId: number,
  logId: number,
  data: { log_date: string | null; log_field_new_value: string | null }
): Promise<boolean> {
  const existing = await query<{ log_id: number }[]>(
    `SELECT log_id
       FROM \`log_list\`
      WHERE log_id = ?
        AND log_table_name = 'vessel_list'
        AND log_table_primary_key_value = ?
        AND log_field_name = 'vessel_incharge'
      LIMIT 1`,
    [logId, String(vesselId)]
  )
  if (existing.length === 0) return false
  await execute(
    `UPDATE \`log_list\`
        SET log_date = ?, log_field_new_value = ?
      WHERE log_id = ?
        AND log_table_name = 'vessel_list'
        AND log_table_primary_key_value = ?
        AND log_field_name = 'vessel_incharge'`,
    [
      data.log_date ?? null,
      data.log_field_new_value ?? null,
      logId,
      String(vesselId),
    ]
  )
  return true
}

export async function getVesselInchargeHistory(
  vesselId: number
): Promise<VesselInchargeHistoryEntry[]> {
  const rows = await query<LogListRow[]>(
    `SELECT log_id, log_table_name, log_table_primary_key,
            log_table_primary_key_value,
            log_field_name, log_filed_old_value, log_field_new_value,
            log_date
       FROM \`log_list\`
      WHERE log_table_name = 'vessel_list'
        AND log_table_primary_key_value = ?
        AND log_field_name = 'vessel_incharge'
        AND NOT (COALESCE(log_filed_old_value, '') = ''
                 AND COALESCE(log_field_new_value, '') = '')
      ORDER BY log_date ASC, log_id ASC`,
    [String(vesselId)]
  )
  return rows.map((r) => ({
    log_id: r.log_id,
    log_filed_old_value: r.log_filed_old_value,
    log_field_new_value: r.log_field_new_value,
    log_date: formatDateTime(r.log_date),
  }))
}

export async function getLogListPaginated(params: {
  page?: number
  pageSize?: number
}): Promise<{ rows: LogListRow[]; total: number; page: number; pageSize: number }> {
  const page = params.page ?? 1
  const pageSize = params.pageSize ?? 50
  const offset = (page - 1) * pageSize
  const [countRows, dataRows] = await Promise.all([
    query<[{ total: number }]>(
      'SELECT COUNT(*) AS total FROM `log_list`'
    ),
    query<LogListRow[]>(
      `SELECT log_id, log_table_name, log_table_primary_key,
              log_table_primary_key_value,
              log_field_name, log_filed_old_value, log_field_new_value,
              log_date
         FROM \`log_list\`
        ORDER BY log_id DESC
        LIMIT ? OFFSET ?`,
      [pageSize, offset]
    ),
  ])
  return {
    rows: dataRows.map((r) => ({
      ...r,
      log_date: formatDateTime(r.log_date),
    })),
    total: countRows[0]?.total ?? 0,
    page,
    pageSize,
  }
}

function formatDateTime(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date) {
    const y = v.getFullYear()
    const m = String(v.getMonth() + 1).padStart(2, '0')
    const d = String(v.getDate()).padStart(2, '0')
    const hh = String(v.getHours()).padStart(2, '0')
    const mm = String(v.getMinutes()).padStart(2, '0')
    const ss = String(v.getSeconds()).padStart(2, '0')
    return `${y}-${m}-${d} ${hh}:${mm}:${ss}`
  }
  return String(v).replace('T', ' ').split('.')[0]
}
