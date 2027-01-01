import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { authRequest } from '../api/client.js';
import AppLayout from '../components/AppLayout.jsx';
import { ErrorMessage, SuccessMessage } from '../components/Message.jsx';
import Badge from '../components/ui/Badge.jsx';
import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import Input from '../components/ui/Input.jsx';
import Loader from '../components/ui/Loader.jsx';
import Select from '../components/ui/Select.jsx';
import Table from '../components/ui/Table.jsx';

const EMPTY = {
  name: '', dateOfBirth: '', sex: 'FEMALE', phone: '', address: '',
  emergencyContactName: '', emergencyContactPhone: '', departmentId: '',
};

export default function AdminPatientsPage() {
  const [patients, setPatients] = useState(null); // null = still loading
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let ignore = false;
    Promise.all([authRequest('/admin/patients'), authRequest('/admin/departments')])
      .then(([p, d]) => {
        if (ignore) return;
        setPatients(p.patients);
        // A patient belongs to a clinical department, so only those are offered.
        setDepartments(d.departments.filter((dep) => dep.kind === 'CLINICAL'));
      })
      .catch((err) => !ignore && setError(err));
    return () => {
      ignore = true;
    };
  }, []);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      const { patient } = await authRequest('/admin/patients', { method: 'POST', body: form });
      setPatients((list) => [{ ...patient, activeAssignments: 0 }, ...list]);
      setForm(EMPTY);
      setNotice(`${patient.name} was registered with record number ${patient.mrn}.`);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppLayout title="Patients" description="Demographics, department and assigned staff. Clinical records are not shown here." back>
      <ErrorMessage error={error} />
      <SuccessMessage>{notice}</SuccessMessage>

      <Card className="card-full" title="Register a patient" headingLevel={2}>
        <form onSubmit={submit} className="form-grid">
          <Input label="Full name" value={form.name} onChange={set('name')} required maxLength={100} />
          <Input label="Date of birth" type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} required />
          <Select label="Sex" value={form.sex} onChange={set('sex')}>
            <option value="FEMALE">Female</option>
            <option value="MALE">Male</option>
            <option value="OTHER">Other</option>
          </Select>
          <Input label="Phone" type="tel" value={form.phone} onChange={set('phone')} required maxLength={20} />
          <Select label="Department" value={form.departmentId} onChange={set('departmentId')} required>
            <option value="">Select department</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
          <Input label="Address (optional)" value={form.address} onChange={set('address')} maxLength={200} />
          <Input label="Emergency contact (optional)" value={form.emergencyContactName} onChange={set('emergencyContactName')} maxLength={100} />
          <Input label="Emergency contact phone (optional)" type="tel" value={form.emergencyContactPhone} onChange={set('emergencyContactPhone')} maxLength={20} />
          <div className="form-actions">
            <Button type="submit" busy={busy} busyText="Registering...">Register patient</Button>
          </div>
        </form>
      </Card>

      {patients === null && !error && <Loader text="Loading patients..." />}
      {patients?.length === 0 && <Card className="card-full"><p className="empty">No patients yet.</p></Card>}
      {patients?.length > 0 && (
        <Card className="card-full">
          <Table caption="Patients">
            <thead>
              <tr><th>Record no.</th><th>Name</th><th>Department</th><th>Status</th><th>Staff</th><th><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td data-label="Record no.">{p.mrn}</td>
                  <td data-label="Name">{p.name}</td>
                  <td data-label="Department">{p.department.name}</td>
                  <td data-label="Status">
                    <Badge tone={p.status === 'ADMITTED' ? 'success' : 'neutral'}>{p.status === 'ADMITTED' ? 'Admitted' : 'Discharged'}</Badge>
                  </td>
                  <td data-label="Staff">{p.activeAssignments}</td>
                  <td data-label="Details"><Link to={`/admin/patients/${p.id}`} className="btn btn-secondary">Open</Link></td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </AppLayout>
  );
}
