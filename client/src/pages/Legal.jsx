import { Link } from 'react-router-dom';

// Shared layout for the legal pages.
function LegalPage({ title, children }) {
  return (
    <div className="page legal">
      <Link className="link small" to="/">Back to hotspots</Link>
      <article className="card legal-card">
        <h1>{title}</h1>
        <p className="muted small">Last updated: December 31, 2026</p>
        {children}
      </article>
    </div>
  );
}

export function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        WifiPlz is a community app where players share Wi-Fi network names and passwords for public places. This policy explains what
        data we collect, why, and what choices you have. It applies to the WifiPlz website and API.
      </p>

      <h2>Who runs WifiPlz</h2>
      <p>
        WifiPlz is operated by Ztroid Labs. Questions about privacy can be sent to ztroidmail@gmail.com or through the feedback form.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Guest players:</strong> a random player name and a device ID that your browser creates on first visit.
          We do not ask for your name, email, or phone number to play as a guest.
        </li>
        <li>
          <strong>Google sign-in (optional):</strong> your Google account ID, display name, profile picture URL, and the email
          address Google reports as verified. We use the email only to keep your history on your account and to identify
          administrator accounts. We do not show your email to other users.
        </li>
        <li>
          <strong>Your activity:</strong> locations you add, the Wi-Fi network name and password you share, optional addresses
          and regions, votes (thumbs up or down), saved passwords, achievements and experience points, the guided-tour status, and your
          profile region (country, state or province, and city) if you choose one.
        </li>
        <li>
          <strong>Approximate location (optional, Android app only):</strong> when you tap "Use my location", the app reads your approximate position once to suggest your city. The position is sent to our server only to find the nearest city. We do not store it, and we do not log it.
        </li>
        <li>
          <strong>Feedback and takedown requests:</strong> messages you send through the feedback form, and the notes and
          status of takedown requests.
        </li>
      </ul>

      <h2>How Wi-Fi passwords are stored</h2>
      <p>
        Wi-Fi passwords are stored encrypted in our database. The network name is stored as written. We also store a keyed
        fingerprint of each post so duplicate posts can be detected without comparing plain text.
      </p>

      <h2>What other people can see</h2>
      <p>
        Anyone can see the locations, network names, passwords, addresses, regions, vote counts, and the public profile of the
        player who shared a password (display name, level, posts, and achievements). Your saved passwords are private to you.
        Your email address is never shown to other users.
      </p>

      <h2>How we use your data</h2>
      <ul>
        <li>To run the service: show passwords, rank them, and keep your progress and history.</li>
        <li>To prevent abuse: one vote per account and per device for each password, duplicate detection, and reviewing takedown requests and reports.</li>
        <li>To suggest nearby or popular places using the region you chose.</li>
        <li>To respond to your feedback and takedown requests.</li>
      </ul>

      <h2>Cookies and browser storage</h2>
      <p>WifiPlz uses only the storage it needs to work. We do not use advertising or tracking cookies at the moment.</p>
      <div className="legal-table-wrap">
        <table className="legal-table">
          <thead>
            <tr><th>Name</th><th>Where</th><th>Purpose</th><th>Lasts</th></tr>
          </thead>
          <tbody>
            <tr><td>wifiplz_device</td><td>Cookie</td><td>Identifies your device as a guest player</td><td>1 year</td></tr>
            <tr><td>Device ID and sign-in token</td><td>Browser local storage</td><td>Keeps you signed in and keeps your guest history</td><td>Until you sign out or clear browser data</td></tr>
            <tr><td>Region prompt and welcome flags</td><td>Local and session storage</td><td>Avoids showing the same popup again</td><td>Local: until cleared. Session: until the tab closes</td></tr>
            <tr><td>Cookie choice</td><td>Local storage</td><td>Remembers your answer to the cookie notice</td><td>Until cleared</td></tr>
          </tbody>
        </table>
      </div>

      <h2>Third parties</h2>
      <ul>
        <li><strong>Google:</strong> when you use Google sign-in, Google processes that sign-in under its own privacy policy.</li>
        <li><strong>Hosting:</strong> the service is hosted by Oracle Cloud.</li>
      </ul>
      <p>
        We do not sell your personal data. If we add advertising in the future, for example through Google AdSense or Google Ad
        Manager, we will update this policy first, and we will ask for your consent where the law requires it.
      </p>

      <h2>How long we keep data</h2>
      <p>
        We keep your data while your account exists. You can delete your account at any time, in the app or on the website (see{' '}
        <Link to="/delete-account">How to delete your account</Link>). Deleting an account removes its posts (with the votes and
        reports on them), saved passwords, achievements and blocks from our live database at once. Votes you cast on other people's
        posts, hotspots you added, and feedback you sent are kept without your name, and are not deleted on a schedule.
        Backups are kept for 30 days. Deletion requests that are not made in the app are processed within 30 days.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>You can clear the cookie and local storage in your browser at any time. This signs you out and resets your guest identity.</li>
        <li>You can delete your own posts and your whole account at any time (see <Link to="/delete-account">How to delete your account</Link>). For other data requests, contact us.</li>
        <li>If you own a location and want a password removed, you can send a takedown request from the location page.</li>
      </ul>

      <h2>Children</h2>
      <p>WifiPlz is not intended for children under 13. If you believe a child has given us personal data, please contact us so we can remove it.</p>

      <h2>Changes to this policy</h2>
      <p>We will post changes on this page and update the date above.</p>
    </LegalPage>
  );
}

export function Terms() {
  return (
    <LegalPage title="Terms of Use">
      <p>By using WifiPlz, you agree to these terms. If you do not agree, please do not use the service.</p>

      <h2>What WifiPlz is for</h2>
      <p>
        WifiPlz lets people share Wi-Fi networks that are open to the public, such as cafés, libraries, parks, and shops. You may
        only share a password for a public network, or a network whose owner or manager has given you permission to share it.
        Do not share passwords for home, office, or private networks without that permission.
      </p>

      <h2>Your account</h2>
      <p>
        You can play as a guest with a random name, or sign in with Google to keep your history on another device. You are
        responsible for activity on your account and your device.
      </p>

      <h2>Content you share</h2>
      <ul>
        <li>You confirm that you have the right to share each network name and password you post.</li>
        <li>You must not post illegal content, personal information about other people, or content meant to harm anyone.</li>
        <li>We may hide or remove content that breaks these terms, is reported, or is the subject of an accepted takedown request.</li>
      </ul>

      <h2>Takedown requests</h2>
      <p>
        If you manage a location, you can ask for its passwords to be removed. We review requests and may hide the location's
        passwords while a request is pending, and we may remove them after review.
      </p>

      <h2>Reporting</h2>
      <p>
        Every shared password and every player profile has a <strong>Report</strong> option in its menu (the three dots). Use it for content that is illegal,
        harmful, spam, a private network, or otherwise breaks these terms. Each report is sent to our admin team for review.
        You can also block a player from the menu on their profile page. Their posts are then hidden for you, and you can unblock them at any time.
      </p>

      <h2>Moderation</h2>
      <p>
        Content posted by players, including network names, passwords, location details, and profiles, is reviewed by our admin
        team when it is reported or when a takedown request is made. We may hide or remove content, and we may limit or suspend
        accounts that break these terms. We do not review every post before it appears.
      </p>

      <h2>No guarantees</h2>
      <p>
        Passwords and addresses are shared by players and may be out of date or wrong. Networks can change or be taken down at any
        time. WifiPlz does not guarantee that any password will work or that any network is available.
      </p>

      <h2>Acceptable use</h2>
      <p>Do not attempt to break the service, scrape it in bulk, abuse votes, or access networks you are not allowed to use.</p>

      <h2>Limitation of liability</h2>
      <p>
        WifiPlz is provided "as is". To the extent the law allows, we are not liable for losses that come from using the service,
        from content posted by players, or from connecting to any Wi-Fi network.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. The date above shows when they last changed.</p>

      <h2>Contact</h2>
      <p>
        Questions about these terms can be sent through the <Link to="/contact">contact page</Link>.
      </p>
    </LegalPage>
  );
}

export function Contact() {
  return (
    <LegalPage title="Contact">
      <p>Questions, feedback, and takedown or privacy requests are welcome.</p>
      <ul>
        <li>
          <strong>Feedback form:</strong> <Link to="/feedback">send feedback in the app</Link>. Signed-in and guest players can both use it.
        </li>
        <li>
          <strong>Email:</strong> ztroidmail@gmail.com
        </li>
      </ul>
      <p className="muted small">
        For a takedown request, open the location and use "Request takedown" so the request is linked to that location.
      </p>
    </LegalPage>
  );
}

export function DeleteAccount() {
  return (
    <LegalPage title="Delete your account">
      <p>
        You can delete your WifiPlz account and its data at any time. Deleting an account is permanent and removes your
        account, display name and sign-in details, your posts (with the votes and reports on them), saved passwords, achievements and
        blocked players. Votes you cast on other people's posts, hotspots you added, and feedback you sent are kept without your
        name. Requests made outside the app are processed within 30 days, and backups are kept for 30 days.
      </p>

      <h2>In the Android app</h2>
      <ol>
        <li>Open your profile (the person icon at the bottom), then tap <strong>Settings</strong>.</li>
        <li>Tap <strong>Delete account</strong> and confirm.</li>
      </ol>

      <h2>On the website</h2>
      <ol>
        <li>Open your profile from the top menu, then choose <strong>Settings</strong>.</li>
        <li>Tap <strong>Delete account</strong> and confirm.</li>
      </ol>

      <h2>If you cannot sign in</h2>
      <p>
        Guest accounts are tied to the device they were created on. If you cannot reach the app or the website, use the{' '}
        <Link to="/contact">contact page</Link> and we will remove the account for you.
      </p>
    </LegalPage>
  );
}
