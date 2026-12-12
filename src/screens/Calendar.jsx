const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar() {
  return (
    <>
      <h1>Content Calendar</h1>
      <p className="sub">Daily, weekly and monthly views arrive in Phase 7.</p>
      <div className="week">
        {DAYS.map((d) => (
          <div className="day" key={d}>{d}</div>
        ))}
      </div>
      <div className="card empty-card">
        <div className="title">No scheduled posts</div>
        <div className="meta">Approved posts will be scheduled here, separately for each brand.</div>
      </div>
    </>
  );
}
