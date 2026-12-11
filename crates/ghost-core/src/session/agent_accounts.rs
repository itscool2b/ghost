//! The profile's added agent accounts ([`crate::agent_accounts`]): the list the Agents page shows,
//! and moving a chat to another account where its limit stopped it.
use super::{SessionError, SessionManager, actor::ChatMsg, lock};
use crate::agent_accounts::{AccountError, AgentAccountsStore, ChatAccount};
use ghost_protocol::agents::{AgentAccounts, AgentUsage};
use std::sync::Arc;

/// An account whose binding window is this full is skipped when Ghost picks one by itself.
pub(crate) const NEAR_LIMIT: f64 = 95.0;

const UNAVAILABLE: &str = "Added accounts are not available in this build.";

impl SessionManager {
    /// Gives agents the profile's added accounts. Without them (tests, the CLI) every agent signs
    /// in on its own.
    pub fn set_agent_accounts(&self, store: Option<Arc<AgentAccountsStore>>) {
        *lock(&self.shared().agent_accounts) = store;
    }

    /// Keeps the usage book in `path` (a local profile's `agent-usage.json`) across restarts.
    pub fn persist_agent_usage(&self, path: &std::path::Path) {
        self.shared().agent_usage.persist_at(path);
    }

    /// What each of the agent's accounts last reported about its usage limits.
    pub fn agent_usage(&self, agent_id: &str) -> AgentUsage {
        self.shared()
            .agent_usage
            .usage(ghost_agents::agent_of(agent_id))
    }

    pub async fn agent_accounts(&self, agent_id: &str) -> Result<AgentAccounts, SessionError> {
        let agent = ghost_agents::agent_of(agent_id).to_owned();
        if self.shared().agent_accounts().is_none() {
            return Ok(AgentAccounts {
                agent_id: agent,
                accounts: Vec::new(),
                active: None,
                unavailable: Some(UNAVAILABLE.into()),
            });
        }
        self.with_accounts(move |store| store.list(&agent)).await
    }

    /// Adds an account from the token `claude setup-token` printed. It is not used until chosen.
    pub async fn add_agent_account(
        &self,
        agent_id: &str,
        name: String,
        token: String,
    ) -> Result<AgentAccounts, SessionError> {
        let agent = ghost_agents::agent_of(agent_id).to_owned();
        let now = crate::time::now_millis();
        self.with_accounts(move |store| store.add(&agent, &name, &token, now))
            .await
    }

    /// Removes an account and its token. Agents running on it keep their process until it stops.
    pub async fn remove_agent_account(
        &self,
        agent_id: &str,
        account_id: String,
    ) -> Result<AgentAccounts, SessionError> {
        let agent = ghost_agents::agent_of(agent_id).to_owned();
        let removed = account_id.clone();
        let accounts = self
            .with_accounts({
                let agent = agent.clone();
                move |store| store.remove(&agent, &account_id)
            })
            .await?;
        if !accounts
            .accounts
            .iter()
            .any(|account| account.id == removed)
        {
            self.shared().agent_usage.forget(&agent, &removed);
        }
        Ok(accounts)
    }

    /// Chooses the account the agent's next starts sign in with (`None`: its own sign-in).
    /// Running agents keep theirs until they start again.
    pub async fn use_agent_account(
        &self,
        agent_id: &str,
        account_id: Option<String>,
    ) -> Result<AgentAccounts, SessionError> {
        let agent = ghost_agents::agent_of(agent_id).to_owned();
        self.with_accounts(move |store| store.activate(&agent, account_id.as_deref()))
            .await
    }

    /// "Continue on ...": `chat_id` signs in with `account_id` (`None`: the agent's own sign-in)
    /// from now on, its agent starts again on it resuming the same session, and what the usage
    /// limit held goes on as a continuation. The chat is asked first: only once it accepts does
    /// the account become the one the agent's new chats start on. Other chats keep theirs.
    pub async fn switch_chat_account(
        &self,
        chat_id: &str,
        agent_id: &str,
        account_id: Option<String>,
    ) -> Result<AgentAccounts, SessionError> {
        let agent = ghost_agents::agent_of(agent_id).to_owned();
        let accounts = self.agent_accounts(&agent).await?;
        if let Some(reason) = accounts.unavailable.clone()
            && account_id.is_some()
        {
            return Err(SessionError::AgentUnavailable(reason));
        }
        let name = match account_id.as_deref() {
            Some(id) => Some(
                accounts
                    .accounts
                    .iter()
                    .find(|account| account.id == id)
                    .map(|account| account.name.clone())
                    .ok_or_else(|| account_error(AccountError::Unknown))?,
            ),
            None => None,
        };
        let account = ChatAccount::from_id(account_id.clone());
        self.ask(chat_id, |reply| ChatMsg::ContinueOnAccount {
            account: account.clone(),
            name: name.clone(),
            reply,
        })
        .await?;
        self.use_agent_account(&agent, account_id).await
    }

    async fn with_accounts<T: Send + 'static>(
        &self,
        work: impl FnOnce(&AgentAccountsStore) -> Result<T, AccountError> + Send + 'static,
    ) -> Result<T, SessionError> {
        if self.shared().is_shutting_down() {
            return Err(SessionError::ShuttingDown);
        }
        let store = self
            .shared()
            .agent_accounts()
            .ok_or_else(|| SessionError::AgentUnavailable(UNAVAILABLE.into()))?;
        tokio::task::spawn_blocking(move || work(&store))
            .await
            .map_err(|_| SessionError::Internal("the account change stopped".into()))?
            .map_err(account_error)
    }
}

/// The account a chat on `model` has the most room on, other than `current` (`None`: the agent's
/// own sign-in): the one whose binding window ([`ghost_protocol::binding_window`]) is least used,
/// of those under [`NEAR_LIMIT`]. A window whose reset has passed counts as empty. An added account
/// that never reported counts as having room; the agent's own sign-in counts only once it has
/// reported, since it may not be signed in at all. Ties go to the account listed first, so the
/// same usage always gives the same choice. With its name, for an added account.
pub(crate) fn roomiest_account(
    accounts: &AgentAccounts,
    usage: &AgentUsage,
    current: Option<&str>,
    model: Option<&str>,
    now: ghost_protocol::Millis,
) -> Option<(ChatAccount, Option<String>)> {
    let used = |account: Option<&str>| -> Option<f64> {
        let report = usage
            .accounts
            .iter()
            .find(|report| report.account_id.as_deref() == account)?;
        let live: Vec<_> = report
            .windows
            .iter()
            .filter(|window| window.resets_at.is_none_or(|at| at > now))
            .cloned()
            .collect();
        Some(
            ghost_protocol::binding_window(&live, model)
                .map_or(0.0, |window| window.used_percent),
        )
    };
    let own = used(None).map(|percent| (ChatAccount::Own, None, percent));
    let added = accounts.accounts.iter().map(|account| {
        (
            ChatAccount::Added {
                id: account.id.clone(),
            },
            Some(account.name.clone()),
            used(Some(&account.id)).unwrap_or(0.0),
        )
    });
    own.into_iter()
        .chain(added)
        .filter(|(account, _, percent)| account.id() != current && *percent < NEAR_LIMIT)
        .min_by(|a, b| a.2.total_cmp(&b.2))
        .map(|(account, name, _)| (account, name))
}

fn account_error(error: AccountError) -> SessionError {
    match error {
        AccountError::Invalid(_) | AccountError::Unknown => {
            SessionError::OptionInvalid(error.to_string())
        }
        AccountError::Unavailable(message) | AccountError::Vault(message) => {
            SessionError::AgentUnavailable(message)
        }
        AccountError::Storage(_) => SessionError::Organization(error.to_string()),
    }
}
