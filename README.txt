Admin defect status update fix

Replace your project's public/admin.js with admin.js from this folder. The updated file adds a status dropdown and remarks field inside Admin Portal > Defect Reports > Details.

The supplied server.js is included for reference only. Its existing requireSupervisor middleware already allows both supervisor and admin roles to call PATCH /api/defects/:id/status, so no backend change is required for admin status updates in this version. Use your project's existing server.js unless it differs from the supplied version.

For Resolved, enter a repair/verification remark of at least 3 characters. The backend stores the status update and adds a defect_history record.

Installation: copy admin.js to public/admin.js, replacing the existing file. Restart npm start, sign out/in to the Admin Portal, open Defect Reports > Details, select a status, enter remarks if resolving, then click Update Status.
