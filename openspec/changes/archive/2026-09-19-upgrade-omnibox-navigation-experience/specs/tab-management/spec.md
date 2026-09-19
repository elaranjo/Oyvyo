## MODIFIED Requirements

### Requirement: URL input reflects the active page
The browser URL input SHALL expose the active tab's committed navigation snapshot, including its final URL, back/forward availability, loading state, origin security state, and main-frame error state, while preserving uncommitted text that the user is actively editing.

#### Scenario: Main-frame navigation updates the URL input
- **WHEN** the active page completes a main-frame navigation, including a redirect
- **THEN** the URL input displays the final page URL and the controls reflect the resulting navigation history

#### Scenario: In-page navigation updates the URL input
- **WHEN** the active page changes its URL through in-page navigation such as a hash or history API update
- **THEN** the URL input displays the new page URL

#### Scenario: Switching tabs updates the URL input
- **WHEN** the user selects a different tab
- **THEN** the URL input and navigation controls display the selected tab's current navigation snapshot

#### Scenario: History navigation updates the URL input
- **WHEN** the user navigates backward or forward in the active tab's history
- **THEN** the URL input displays the resulting page URL after navigation completes

#### Scenario: User editing is not overwritten before navigation
- **WHEN** the user is typing or editing a URL before submitting navigation and only title, favicon, loading progress, or other non-navigation metadata changes
- **THEN** the URL input retains the user's in-progress text

#### Scenario: External navigation supersedes editing
- **WHEN** the active tab starts a main-frame navigation that was not initiated by confirming the current omnibox edit
- **THEN** the edit is ended and the URL input follows the active tab's committed navigation state

#### Scenario: Failed main-frame navigation is published
- **WHEN** the active tab's main-frame navigation fails
- **THEN** its snapshot exposes the attempted URL, a non-loading state, and the error category without reporting a successful commit
