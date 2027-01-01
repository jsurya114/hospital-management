import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage } from '../components/Message.jsx';
import Card from '../components/ui/Card.jsx';
import Loader from '../components/ui/Loader.jsx';
import Select from '../components/ui/Select.jsx';
import Table from '../components/ui/Table.jsx';
import { usePurpose, purposeLabel } from './usePurpose.js';

export default function PatientsPage() {
  const { purposes, purpose, setPurpose, error: purposeError } = usePurpose();
  const [patients, setPatients] = useState(null); // null = still loading
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!purpose) return undefined;
    let ignore = false;
    setPatients(null);
    setError(null);
    authRequest('/patients', { purpose })
      .then((d) => !ignore && setPatients(d.patients))
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, [purpose]);

  return (
    <AppLayout title="Patients" description="Only patients you are allowed to open for the chosen purpose are listed." back>
      <ErrorMessage error={purposeError ?? error} />
      {purposes?.length === 0 && <Card className="card-full"><p className="empty">Your role has no access to patient records.</p></Card>}
      {purposes?.length > 0 && (
        <Card className="card-full">
          <Select label="Purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            {purposes.map((p) => <option key={p} value={p}>{purposeLabel(p)}</option>)}
          </Select>
        </Card>
      )}
      {purpose && patients === null && !error && <Loader text="Loading patients..." />}
      {patients?.length === 0 && <Card className="card-full"><p className="empty">No patients to show.</p></Card>}
      {patients?.length > 0 && (
        <Card className="card-full">
          <Table caption="Patients">
            <thead><tr><th>Record no.</th><th>Name</th><th>Department</th><th><span className="sr-only">Open</span></th></tr></thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td data-label="Record no.">{p.mrn}</td>
                  <td data-label="Name">{p.name}</td>
                  <td data-label="Department">{p.department.name}</td>
                  <td data-label="Open">
                    <Link to={`/patients/${p.id}`} state={{ purpose }} className="btn btn-secondary">Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppLayout>
  );
}
