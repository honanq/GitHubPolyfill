#import "GitHubPolyfillConfig.h"
#import "GitHubPolyfillPreferences.h"

@interface GitHubPolyfillConfig ()
@property (atomic, copy) NSDictionary *snapshot;
@property (nonatomic, strong) dispatch_queue_t reloadQueue;
@end

static void githubpolyfill_preferencesDidChange(CFNotificationCenterRef center, void *observer,
                                          CFStringRef name, const void *object, CFDictionaryRef info) {
    GitHubPolyfillConfig *config = (__bridge GitHubPolyfillConfig *)observer;
    dispatch_async(config.reloadQueue, ^{
        [config githubpolyfill_reload];
    });
}

@implementation GitHubPolyfillConfig

+ (instancetype)githubpolyfill_shared {
    static GitHubPolyfillConfig *instance;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        instance = [[self alloc] init];
    });
    return instance;
}

- (instancetype)init {
    self = [super init];
    if (self) {
        _reloadQueue = dispatch_queue_create("com.honanq.githubpolyfill.preferences", DISPATCH_QUEUE_SERIAL);
        [self githubpolyfill_reload];
        CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(),
            (__bridge const void *)self, githubpolyfill_preferencesDidChange,
            (__bridge CFStringRef)GitHubPolyfillPreferencesChanged, NULL,
            CFNotificationSuspensionBehaviorDeliverImmediately);
        // Close the window between the first read and observer registration.
        dispatch_async(_reloadQueue, ^{ [self githubpolyfill_reload]; });
    }
    return self;
}

- (void)githubpolyfill_reload {
    self.snapshot = githubpolyfill_readPreferences();
    dispatch_async(dispatch_get_main_queue(), ^{
        [[NSNotificationCenter defaultCenter] postNotificationName:GitHubPolyfillPreferencesChanged object:self];
    });
}

- (id)githubpolyfill_valueForKey:(NSString *)key defaultValue:(id)defaultValue {
    return self.snapshot[key] ?: defaultValue;
}

- (BOOL)githubpolyfill_isEnabled {
    id value = [self githubpolyfill_valueForKey:@"enabled" defaultValue:@(YES)];
    return [value isKindOfClass:[NSNumber class]] ? [value boolValue] : YES;
}

- (void)dealloc {
    CFNotificationCenterRemoveEveryObserver(CFNotificationCenterGetDarwinNotifyCenter(),
                                            (__bridge const void *)self);
}

@end
