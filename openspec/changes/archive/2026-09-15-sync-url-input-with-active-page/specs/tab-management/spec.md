## ADDED Requirements

### Requirement: URL input reflects the active page
The browser URL input SHALL display the committed URL of the currently active page whenever the active tab's navigation state changes.

#### Scenario: Main-frame navigation updates the URL input
- **WHEN** the active page completes a main-frame navigation, including a redirect
- **THEN** the URL input displays the final page URL

#### Scenario: In-page navigation updates the URL input
- **WHEN** the active page changes its URL through in-page navigation such as a hash or history API update
- **THEN** the URL input displays the new page URL

#### Scenario: Switching tabs updates the URL input
- **WHEN** the user selects a different tab
- **THEN** the URL input displays the selected tab's current URL

#### Scenario: History navigation updates the URL input
- **WHEN** the user navigates backward or forward in the active tab's history
- **THEN** the URL input displays the resulting page URL after navigation completes

#### Scenario: User editing is not overwritten before navigation
- **WHEN** the user is typing or editing a URL before submitting navigation and no page navigation state has changed
- **THEN** the URL input retains the user's in-progress text
