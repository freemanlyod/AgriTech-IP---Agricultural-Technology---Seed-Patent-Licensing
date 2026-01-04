;; AgriTech IP - Agricultural Technology & Seed Patent Licensing Smart Contract
;; This contract manages intellectual property licensing for agricultural innovations

;; Constants
(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-found (err u101))
(define-constant err-unauthorized (err u102))
(define-constant err-already-exists (err u103))
(define-constant err-invalid-params (err u104))
(define-constant err-insufficient-payment (err u105))
(define-constant err-license-expired (err u106))
(define-constant err-license-inactive (err u107))
(define-constant err-patent-inactive (err u108))

;; Data Variables
(define-data-var patent-id-nonce uint u0)
(define-data-var license-id-nonce uint u0)
(define-data-var royalty-pool uint u0)

;; Patent Categories
(define-constant category-seed u1)
(define-constant category-biotech u2)
(define-constant category-equipment u3)
(define-constant category-process u4)
(define-constant category-genetics u5)

;; Data Maps

;; Patent Registry
(define-map patents
  { patent-id: uint }
  {
    owner: principal,
    name: (string-ascii 100),
    description: (string-ascii 500),
    category: uint,
    filing-date: uint,
    expiry-date: uint,
    license-fee: uint,
    royalty-rate: uint, ;; basis points (e.g., 500 = 5%)
    exclusive: bool,
    active: bool,
    metadata-uri: (string-ascii 256)
  }
)

;; License Registry
(define-map licenses
  { license-id: uint }
  {
    patent-id: uint,
    licensee: principal,
    licensor: principal,
    start-date: uint,
    end-date: uint,
    fee-paid: uint,
    royalty-rate: uint,
    exclusive: bool,
    territory: (string-ascii 50),
    active: bool
  }
)

;; Patent ownership tracking
(define-map patent-owners
  { owner: principal, patent-id: uint }
  { exists: bool }
)

;; Licensee tracking
(define-map licensee-patents
  { licensee: principal, patent-id: uint }
  { license-id: uint, active: bool }
)

;; Royalty tracking
(define-map royalty-payments
  { license-id: uint, payment-id: uint }
  {
    amount: uint,
    timestamp: uint,
    revenue-reported: uint,
    payer: principal
  }
)

(define-map royalty-payment-nonce
  { license-id: uint }
  { nonce: uint }
)

;; Patent transfer history
(define-map transfer-history
  { patent-id: uint, transfer-id: uint }
  {
    from: principal,
    to: principal,
    timestamp: uint,
    price: uint
  }
)

(define-map transfer-nonce
  { patent-id: uint }
  { nonce: uint }
)

;; Read-only functions

(define-read-only (get-patent (patent-id uint))
  (map-get? patents { patent-id: patent-id })
)

(define-read-only (get-license (license-id uint))
  (map-get? licenses { license-id: license-id })
)

(define-read-only (get-royalty-pool)
  (ok (var-get royalty-pool))
)

(define-read-only (check-license-active (license-id uint) (current-time uint))
  (match (map-get? licenses { license-id: license-id })
    license-data
      (ok (and 
        (get active license-data)
        (>= current-time (get start-date license-data))
        (<= current-time (get end-date license-data))
      ))
    (ok false)
  )
)

(define-read-only (has-valid-license (licensee principal) (patent-id uint) (current-time uint))
  (match (map-get? licensee-patents { licensee: licensee, patent-id: patent-id })
    license-info
      (if (get active license-info)
        (check-license-active (get license-id license-info) current-time)
        (ok false)
      )
    (ok false)
  )
)

(define-read-only (is-patent-owner (owner principal) (patent-id uint))
  (default-to false (get exists (map-get? patent-owners { owner: owner, patent-id: patent-id })))
)

(define-read-only (calculate-royalty (revenue uint) (royalty-rate uint))
  (ok (/ (* revenue royalty-rate) u10000))
)

;; Public functions

;; Register a new patent
(define-public (register-patent 
    (name (string-ascii 100))
    (description (string-ascii 500))
    (category uint)
    (filing-date uint)
    (duration uint) ;; duration in seconds
    (license-fee uint)
    (royalty-rate uint)
    (exclusive bool)
    (metadata-uri (string-ascii 256))
  )
  (let
    (
      (new-patent-id (+ (var-get patent-id-nonce) u1))
      (expiry-date (+ filing-date duration))
    )
    ;; Validate inputs
    (asserts! (> (len name) u0) err-invalid-params)
    (asserts! (<= royalty-rate u10000) err-invalid-params) ;; max 100%
    (asserts! (> duration u0) err-invalid-params)
    
    ;; Create patent record
    (map-set patents
      { patent-id: new-patent-id }
      {
        owner: tx-sender,
        name: name,
        description: description,
        category: category,
        filing-date: filing-date,
        expiry-date: expiry-date,
        license-fee: license-fee,
        royalty-rate: royalty-rate,
        exclusive: exclusive,
        active: true,
        metadata-uri: metadata-uri
      }
    )
    
    ;; Track ownership
    (map-set patent-owners
      { owner: tx-sender, patent-id: new-patent-id }
      { exists: true }
    )
    
    ;; Initialize transfer nonce
    (map-set transfer-nonce
      { patent-id: new-patent-id }
      { nonce: u0 }
    )
    
    ;; Update nonce
    (var-set patent-id-nonce new-patent-id)
    
    (ok new-patent-id)
  )
)

;; Purchase a license
(define-public (purchase-license
    (patent-id uint)
    (start-date uint)
    (duration uint) ;; duration in seconds
    (territory (string-ascii 50))
  )
  (let
    (
      (patent-data (unwrap! (map-get? patents { patent-id: patent-id }) err-not-found))
      (new-license-id (+ (var-get license-id-nonce) u1))
      (end-date (+ start-date duration))
      (license-fee (get license-fee patent-data))
    )
    ;; Validate patent is active
    (asserts! (get active patent-data) err-patent-inactive)
    
    ;; Check if exclusive and already licensed
    (asserts! (not (and 
      (get exclusive patent-data)
      (is-some (map-get? licensee-patents { licensee: tx-sender, patent-id: patent-id }))
    )) err-already-exists)
    
    ;; Validate dates
    (asserts! (< start-date end-date) err-invalid-params)
    (asserts! (<= end-date (get expiry-date patent-data)) err-invalid-params)
    
    ;; Process payment
    (try! (stx-transfer? license-fee tx-sender (get owner patent-data)))
    
    ;; Create license
    (map-set licenses
      { license-id: new-license-id }
      {
        patent-id: patent-id,
        licensee: tx-sender,
        licensor: (get owner patent-data),
        start-date: start-date,
        end-date: end-date,
        fee-paid: license-fee,
        royalty-rate: (get royalty-rate patent-data),
        exclusive: (get exclusive patent-data),
        territory: territory,
        active: true
      }
    )
    
    ;; Track licensee
    (map-set licensee-patents
      { licensee: tx-sender, patent-id: patent-id }
      { license-id: new-license-id, active: true }
    )
    
    ;; Initialize royalty payment nonce
    (map-set royalty-payment-nonce
      { license-id: new-license-id }
      { nonce: u0 }
    )
    
    ;; Update nonce
    (var-set license-id-nonce new-license-id)
    
    (ok new-license-id)
  )
)

;; Pay royalties
(define-public (pay-royalty
    (license-id uint)
    (revenue-reported uint)
    (payment-timestamp uint)
  )
  (let
    (
      (license-data (unwrap! (map-get? licenses { license-id: license-id }) err-not-found))
      (royalty-amount (unwrap! (calculate-royalty revenue-reported (get royalty-rate license-data)) err-invalid-params))
      (payment-nonce-data (default-to { nonce: u0 } (map-get? royalty-payment-nonce { license-id: license-id })))
      (new-payment-id (+ (get nonce payment-nonce-data) u1))
    )
    ;; Validate caller is licensee
    (asserts! (is-eq tx-sender (get licensee license-data)) err-unauthorized)
    
    ;; Validate license is active
    (asserts! (get active license-data) err-license-inactive)
    
    ;; Process royalty payment
    (try! (stx-transfer? royalty-amount tx-sender (get licensor license-data)))
    
    ;; Record payment
    (map-set royalty-payments
      { license-id: license-id, payment-id: new-payment-id }
      {
        amount: royalty-amount,
        timestamp: payment-timestamp,
        revenue-reported: revenue-reported,
        payer: tx-sender
      }
    )
    
    ;; Update nonce
    (map-set royalty-payment-nonce
      { license-id: license-id }
      { nonce: new-payment-id }
    )
    
    ;; Add to royalty pool (for potential distribution)
    (var-set royalty-pool (+ (var-get royalty-pool) royalty-amount))
    
    (ok royalty-amount)
  )
)

;; Transfer patent ownership
(define-public (transfer-patent
    (patent-id uint)
    (new-owner principal)
    (sale-price uint)
    (transfer-timestamp uint)
  )
  (let
    (
      (patent-data (unwrap! (map-get? patents { patent-id: patent-id }) err-not-found))
      (transfer-nonce-data (default-to { nonce: u0 } (map-get? transfer-nonce { patent-id: patent-id })))
      (new-transfer-id (+ (get nonce transfer-nonce-data) u1))
    )
    ;; Validate caller is owner
    (asserts! (is-eq tx-sender (get owner patent-data)) err-unauthorized)
    
    ;; Process payment if applicable
    (if (> sale-price u0)
      (try! (stx-transfer? sale-price new-owner tx-sender))
      true
    )
    
    ;; Update patent ownership
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data { owner: new-owner })
    )
    
    ;; Update ownership tracking
    (map-delete patent-owners { owner: tx-sender, patent-id: patent-id })
    (map-set patent-owners
      { owner: new-owner, patent-id: patent-id }
      { exists: true }
    )
    
    ;; Record transfer history
    (map-set transfer-history
      { patent-id: patent-id, transfer-id: new-transfer-id }
      {
        from: tx-sender,
        to: new-owner,
        timestamp: transfer-timestamp,
        price: sale-price
      }
    )
    
    ;; Update transfer nonce
    (map-set transfer-nonce
      { patent-id: patent-id }
      { nonce: new-transfer-id }
    )
    
    (ok true)
  )
)

;; Revoke a license
(define-public (revoke-license (license-id uint))
  (let
    (
      (license-data (unwrap! (map-get? licenses { license-id: license-id }) err-not-found))
    )
    ;; Validate caller is licensor
    (asserts! (is-eq tx-sender (get licensor license-data)) err-unauthorized)
    
    ;; Deactivate license
    (map-set licenses
      { license-id: license-id }
      (merge license-data { active: false })
    )
    
    ;; Update licensee tracking
    (map-set licensee-patents
      { licensee: (get licensee license-data), patent-id: (get patent-id license-data) }
      { license-id: license-id, active: false }
    )
    
    (ok true)
  )
)

;; Update patent status
(define-public (update-patent-status (patent-id uint) (active bool))
  (let
    (
      (patent-data (unwrap! (map-get? patents { patent-id: patent-id }) err-not-found))
    )
    ;; Validate caller is owner
    (asserts! (is-eq tx-sender (get owner patent-data)) err-unauthorized)
    
    ;; Update status
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data { active: active })
    )
    
    (ok true)
  )
)

;; Update license terms (by licensor)
(define-public (update-license-fee (patent-id uint) (new-fee uint))
  (let
    (
      (patent-data (unwrap! (map-get? patents { patent-id: patent-id }) err-not-found))
    )
    ;; Validate caller is owner
    (asserts! (is-eq tx-sender (get owner patent-data)) err-unauthorized)
    
    ;; Update fee
    (map-set patents
      { patent-id: patent-id }
      (merge patent-data { license-fee: new-fee })
    )
    
    (ok true)
  )
)