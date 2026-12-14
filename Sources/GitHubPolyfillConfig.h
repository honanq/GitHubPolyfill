#pragma once

#import <Foundation/Foundation.h>

@interface GitHubPolyfillConfig : NSObject
+ (instancetype)githubpolyfill_shared;
- (BOOL)githubpolyfill_isEnabled;
- (id)githubpolyfill_valueForKey:(NSString *)key defaultValue:(id)defaultValue;
- (void)githubpolyfill_reload;
@end
