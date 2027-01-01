import { useCallback, useEffect, useState } from 'react';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage } from '../components/Message.jsx';
import Alert from '../components/ui/Alert.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Select from '../components/ui/Select.jsx';
import Table from '../components/ui/Table.jsx';

const PAGE = 50;
const PROBLEMS = {
  ENTRY_CHANGED: 'an entry was changed',
  BROKEN_LINK: 'the link to the entry before it is broken',
  MISSING_ENTRY: 'an entry is missing',
};

export default function AdminAuditPage() {
  const [entries, setEntries] = useState(null); // null = still loading
  const [more, setMore] = useState(false);
  const [result, setResult] = useState('');
  const [check, setCheck] = useState(null); // the answer of the last verification
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const query = (beforeSeq) => {
    const q = new URLSearchParams({ limit: String(PAGE) });
    if (result) q.set('result', result);
    if (beforeSeq) q.set('beforeSeq', String(beforeSeq));
    return `/admin/audit?${q}`;
  };

  const loadFirst = useCallback(() => {
    let ignore = false;
    setEntries(null);
    setError(null);
    authRequest(query())
      .then((d) => {
        if (ignore) return;
        setEntries(d.entries);
        setMore(d.entries.length === PAGE);
      })
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => loadFirst(), [loadFirst]);

  async function loadMore() {
    setBusy('more');
    try {
      const d = await authRequest(query(entries.at(-1).seq));
      setEntries((list) => [...list, ...d.entries]);
      setMore(d.entries.length === PAGE);
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  async function verify() {
    setBusy('verify');
    setError(null);
    try {
      setCheck(await authRequest('/admin/audit/verify'));
    } catch (err) {
      setError(err);
    } finally {
      setBusy('');
    }
  }

  return (
    <AppLayout title="Audit log" description="Every request for patient records, allowed or denied. Entries cannot be changed." back>
      <ErrorMessage error={error} />
      <Card className="card-full">
        <div className="row">
          <Button busy={busy === 'verify'} busyText="Checking..." onClick={verify}>Verify the log</Button>
          <Select label="Show" value={result} onChange={(e) => setResult(e.target.value)}>
            <option value="">All requests</option>
            <option value="ALLOWED">Allowed only</option>
            <option value="DENIED">Denied only</option>
          </Select>
        </div>
        {check?.valid && <Alert variant="success"><p>The log is intact: {check.entries} entries checked.</p></Alert>}
        {check && !check.valid && (
          <Alert variant="error"><p>The log does not match its seals at entry {check.brokenAtSeq}: {PROBLEMS[check.problem] ?? check.problem}.</p></Alert>
        )}
      </Card>

      {entries === null && !error && <Loader text="Loading the log..." />}
      {entries?.length === 0 && <Card className="card-full"><p className="empty">No entries.</p></Card>}
      {entries?.length > 0 && (
        <Card className="card-full">
          <Table caption="Audit log">
            <thead>
              <tr><th>No.</th><th>Time</th><th>User</th><th>About</th><th>Action</th><th>Purpose</th><th>Result</th><th>Reason</th></tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.seq}>
                  <td data-label="No.">{e.seq}</td>
                  <td data-label="Time">{new Date(e.createdAt).toLocaleString()}</td>
                  <td data-label="User">{e.user.name} ({e.userRole.replace('_', ' ').toLowerCase()})</td>
                  <td data-label="About">
                    {[e.patient ? `${e.patient.name} (${e.patient.mrn})` : e.patientId, e.targetUser?.name, e.detail].filter(Boolean).join(' · ') || '-'}
                  </td>
                  <td data-label="Action">{e.action.replaceAll('_', ' ').toLowerCase()}</td>
                  <td data-label="Purpose">{e.purpose ? e.purpose.replace('_', ' ').toLowerCase() : '-'}</td>
                  <td data-label="Result"><Badge tone={e.result === 'ALLOWED' ? 'success' : 'danger'}>{e.result.toLowerCase()}</Badge></td>
                  <td data-label="Reason">{e.reason.replaceAll('_', ' ').toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </Table>
          {more && <div className="row"><Button variant="secondary" busy={busy === 'more'} busyText="Loading..." onClick={loadMore}>Load older entries</Button></div>}
        </Card>
      )}
    </AppLayout>
  );
}
