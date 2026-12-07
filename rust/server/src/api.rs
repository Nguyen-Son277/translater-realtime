//! Account, room and community HTTP routes.
use crate::{AppState, account_routes, admin_accounts, community, room_routes};
use axum::Router;
pub fn router() -> Router<AppState> {
    account_routes::router()
        .merge(admin_accounts::router())
        .merge(room_routes::router())
        .merge(community::router())
}
