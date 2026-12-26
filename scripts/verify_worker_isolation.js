(async () => {
  try {
    const base = process.env.WORKER_BASE_URL || "http://localhost:5503";
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-portal-role': 'worker' },
      body: JSON.stringify({ email: 'worker@railway.local', password: 'Worker@123' })
    });
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    const loginData = await loginRes.json();
    console.log('Worker logged in:', loginData.user?.name, '| State:', loginData.user?.state);

    const inspRes = await fetch(`${base}/api/inspections`, {
      headers: { 'Cookie': cookie, 'x-portal-role': 'worker' }
    });
    const inspData = await inspRes.json();
    console.log('\nTotal inspections returned for worker:', inspData.inspections?.length);
    const inspStates = [...new Set(inspData.inspections.map(i => i.state))];
    console.log('Unique states across inspections:', inspStates);

    const defRes = await fetch(`${base}/api/defects`, {
      headers: { 'Cookie': cookie, 'x-portal-role': 'worker' }
    });
    const defData = await defRes.json();
    console.log('\nTotal defects returned for worker:', defData.defects?.length);
    const defStates = [...new Set(defData.defects.map(d => d.state))];
    console.log('Unique states across defects:', defStates);

    const nonRajasthanInsp = inspData.inspections.filter(i => i.state !== 'Rajasthan');
    const nonRajasthanDef = defData.defects.filter(d => d.state !== 'Rajasthan');

    if (nonRajasthanInsp.length === 0 && nonRajasthanDef.length === 0) {
      console.log('\n>>> SUCCESS: Worker portal is 100% strictly scoped to Rajasthan. Zero foreign state clutter! <<<');
    } else {
      console.error('FAIL: Found foreign state records:', nonRajasthanInsp, nonRajasthanDef);
      process.exit(1);
    }
  } catch (err) {
    console.error('Error during verification:', err);
    process.exit(1);
  }
})();
